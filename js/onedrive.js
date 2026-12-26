// Synchronizacja przez folder aplikacji w OneDrive (OneDrive/Aplikacje/<nazwa>).
// Każde urządzenie zapisuje wyłącznie swój plik devices/<id>.json i scala pliki pozostałych.
import { MS_CLIENT_ID } from './config.js';
import { uid } from './store.js';

const AUTH = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const GRAPH = 'https://graph.microsoft.com/v1.0/me/drive/special/approot';
const SCOPE = 'openid profile offline_access Files.ReadWrite.AppFolder';
const K = { token: 'kronika.ms', pkce: 'kronika.pkce', device: 'kronika.device', sync: 'kronika.sync', silent: 'kronika.silent' };

const read = (k, s = localStorage) => { try { return JSON.parse(s.getItem(k)); } catch { return null; } };
const write = (k, v, s = localStorage) => s.setItem(k, JSON.stringify(v));
const redirectUri = () => new URL('./', location.href.split(/[?#]/)[0]).href;
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

export class LoginNeeded extends Error {}
export const isConfigured = () => !!MS_CLIENT_ID;
export const isConnected = () => !!read(K.token);
export const lastSync = () => read(K.sync)?.at || null;

export async function signIn({ silent = false } = {}) {
  const verifier = random(), state = random();
  write(K.pkce, { verifier, state });
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const params = new URLSearchParams({
    client_id: MS_CLIENT_ID, response_type: 'code', response_mode: 'query', redirect_uri: redirectUri(),
    scope: SCOPE, state, code_challenge: challenge, code_challenge_method: 'S256',
  });
  if (silent) params.set('prompt', 'none');
  location.assign(`${AUTH}/authorize?${params}`);
}

export function signOut() {
  localStorage.removeItem(K.token);
  localStorage.removeItem(K.sync);
}

async function tokenRequest(body) {
  const res = await fetch(`${AUTH}/token`, {
    method: 'POST', body: new URLSearchParams({ client_id: MS_CLIENT_ID, scope: SCOPE, ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.error === 'invalid_grant' || data.error === 'interaction_required') throw new LoginNeeded('Sesja OneDrive wygasła');
    throw new Error(`Logowanie do OneDrive nie powiodło się (${res.status})`);
  }
  write(K.token, { access: data.access_token, refresh: data.refresh_token, expires: Date.now() + (data.expires_in - 120) * 1000 });
  return data.access_token;
}

/** Kończy logowanie po powrocie z ekranu Microsoftu. Zwraca true, jeśli właśnie się zalogowano. */
export async function handleRedirect() {
  const p = new URLSearchParams(location.search);
  if (!p.has('state') || !(p.has('code') || p.has('error'))) return false;
  const pkce = read(K.pkce);
  localStorage.removeItem(K.pkce);
  history.replaceState(null, '', redirectUri());
  if (!pkce || pkce.state !== p.get('state')) return false;
  if (p.has('error')) {
    if (['login_required', 'interaction_required', 'consent_required', 'access_denied'].includes(p.get('error'))) return false;
    throw new Error('Microsoft odrzucił logowanie: ' + p.get('error'));
  }
  await tokenRequest({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: redirectUri(), code_verifier: pkce.verifier });
  return true;
}

/** Token odświeżania dla aplikacji w przeglądarce żyje 24 h; potem raz na sesję próbujemy cichego logowania. */
export function trySilentSignIn() {
  if (sessionStorage.getItem(K.silent)) return false;
  sessionStorage.setItem(K.silent, '1');
  signIn({ silent: true });
  return true;
}

let refreshing = null;
async function token() {
  const t = read(K.token);
  if (!t) throw new LoginNeeded('Nie połączono z OneDrive');
  if (Date.now() < t.expires) return t.access;
  refreshing ??= tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh }).finally(() => { refreshing = null; });
  return refreshing;
}

async function graph(path, init = {}) {
  const res = await fetch(GRAPH + path, { ...init, headers: { Authorization: `Bearer ${await token()}`, ...init.headers } });
  if (res.status === 401) throw new LoginNeeded('Sesja OneDrive wygasła');
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`OneDrive: błąd ${res.status}`);
  return res;
}

export const drive = {
  async list() {
    const files = [];
    let path = ':/devices:/children?$select=name,eTag&$top=200';
    while (path) {
      const data = await (await graph(path))?.json();
      files.push(...(data?.value || []));
      path = data?.['@odata.nextLink']?.split('/approot')[1] || null;
    }
    return files;
  },
  async read(name) { return (await graph(`:/devices/${encodeURIComponent(name)}:/content`))?.json() ?? null; },
  async write(name, data) {
    await graph(`:/devices/${encodeURIComponent(name)}:/content`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
  },
};

/** Jeden przebieg: pobierz zmienione pliki innych urządzeń, scal, wyślij swój. */
export async function syncOnce(store, api, me, memo) {
  const etags = { ...memo.etags };
  let received = 0;
  for (const f of await api.list()) {
    if (!f.name.endsWith('.json') || f.name === `${me}.json` || etags[f.name] === f.eTag) continue;
    received += store.merge(await api.read(f.name));
    etags[f.name] = f.eTag;
  }
  let pushedRev = memo.pushedRev;
  if (pushedRev !== store.rev) {
    const rev = store.rev;
    await api.write(`${me}.json`, store.export());
    pushedRev = rev;
  }
  return { memo: { etags, pushedRev, at: Date.now() }, received };
}

let running = null;
export function sync(store) {
  running ??= (async () => {
    let me = read(K.device);
    if (!me) { me = uid(); write(K.device, me); }
    const { memo, received } = await syncOnce(store, drive, me, read(K.sync) || {});
    if (isConnected()) write(K.sync, memo);
    return received;
  })().finally(() => { running = null; });
  return running;
}
