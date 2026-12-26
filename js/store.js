// Dane: trzymane lokalnie (localStorage), scalane między urządzeniami po polu `updated`.
export const TYPES = {
  film:   { one: 'Film',    many: 'Filmy',   forms: ['film', 'filmy', 'filmów'],       unit: 'min',     amount: 'Czas trwania (min)', creator: 'Reżyseria' },
  serial: { one: 'Serial',  many: 'Seriale', forms: ['serial', 'seriale', 'seriali'],  unit: 'odc.',    amount: 'Liczba odcinków',    creator: 'Twórcy / stacja' },
  book:   { one: 'Książka', many: 'Książki', forms: ['książka', 'książki', 'książek'], unit: 'str.',    amount: 'Liczba stron',       creator: 'Autor' },
  game:   { one: 'Gra',     many: 'Gry',     forms: ['gra', 'gry', 'gier'],            unit: 'godz.',   amount: 'Czas gry (godz.)',   creator: 'Studio / platforma' },
};
export const STATUSES = { done: 'Ukończone', now: 'W trakcie', plan: 'W planach', drop: 'Porzucone' };

const KEY = 'kronika.data';
// Aplikacja nazywała się wcześniej „Odhaczone”: przenosimy dane zapisane pod starą nazwą.
for (const old of Object.keys(localStorage).filter(k => k.startsWith('odhaczone.'))) {
  const key = old.replace('odhaczone.', 'kronika.');
  if (localStorage.getItem(key) === null) {
    const value = localStorage.getItem(old);
    localStorage.removeItem(old);
    localStorage.setItem(key, value);
  }
}
const str = (v, max = 500) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '');
const num = (v, min, max) => {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};
export const uid = () => crypto.randomUUID();
export const today = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Data ukończenia: 'RRRR-MM-DD', sam rok 'RRRR' albo '' (nie pamiętam). */
export function validDate(v) {
  if (/^\d{4}$/.test(v)) return v;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-').map(Number);
    if (today(new Date(y, m - 1, d)) === v) return v;
  }
  return '';
}

/** Sprowadza rekord (także z importu lub chmury) do znanego, bezpiecznego kształtu. */
export function normalizeItem(x) {
  if (!x || typeof x !== 'object' || !str(x.id)) return null;
  const cover = str(x.cover, 1000);
  return {
    id: str(x.id, 80),
    type: Object.hasOwn(TYPES, x.type) ? x.type : 'film',
    title: str(x.title, 300),
    year: num(x.year, 0, 2200),
    creator: str(x.creator, 300),
    cover: /^https:\/\//.test(cover) ? cover : '',
    status: Object.hasOwn(STATUSES, x.status) ? x.status : 'plan',
    rating: num(x.rating, 1, 10),
    fav: !!x.fav,
    notes: str(x.notes, 5000),
    epLen: num(x.epLen, 1, 1000),
    size: num(x.size, 0, 100000),
    seasons: Array.isArray(x.seasons)
      ? x.seasons.slice(0, 100).map(s => ({ n: num(s?.n, 0, 1000), eps: num(s?.eps, 0, 10000) })).filter(s => s.n != null)
      : [],
    finishes: Array.isArray(x.finishes)
      ? x.finishes.slice(0, 500).map(f => ({
          id: str(f?.id, 80) || uid(),
          date: validDate(str(f?.date)),
          label: str(f?.label, 100),
          amount: num(f?.amount, 0, 100000),
        }))
      : [],
    created: num(x.created, 0, 1e14) ?? 0,
    updated: num(x.updated, 0, 1e14) ?? 0,
    deleted: !!x.deleted,
  };
}

function normalizeGoal(year, g) {
  if (!/^\d{4}$/.test(year) || !g || typeof g !== 'object') return null;
  const out = { updated: num(g.updated, 0, 1e14) ?? 0 };
  for (const t of Object.keys(TYPES)) out[t] = num(g[t], 0, 10000) || 0;
  return out;
}

export const emptyState = () => ({ items: {}, goals: {} });

/** Scala `incoming` do `state`; wygrywa nowsza zmiana. Zwraca liczbę zmienionych rekordów. */
export function mergeInto(state, incoming) {
  let changed = 0;
  for (const raw of Object.values(incoming?.items ?? {})) {
    const item = normalizeItem(raw);
    if (!item) continue;
    const mine = Object.hasOwn(state.items, item.id) ? state.items[item.id] : null;
    if (!mine || item.updated > mine.updated) { state.items[item.id] = item; changed++; }
  }
  for (const [year, raw] of Object.entries(incoming?.goals ?? {})) {
    const goal = normalizeGoal(year, raw);
    if (goal && (!state.goals[year] || goal.updated > state.goals[year].updated)) { state.goals[year] = goal; changed++; }
  }
  return changed;
}

export const store = {
  state: emptyState(),
  rev: 0,
  listeners: new Set(),

  load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (raw) { mergeInto(this.state, raw); this.rev = raw.rev || 0; }
    } catch (e) {
      // Nie nadpisujemy uszkodzonych danych bez śladu.
      localStorage.setItem(KEY + '.uszkodzone', localStorage.getItem(KEY) || '');
      console.error('Nie udało się wczytać danych', e);
    }
  },
  save() {
    this.rev++;
    localStorage.setItem(KEY, JSON.stringify({ ...this.state, rev: this.rev }));
    this.listeners.forEach(fn => fn());
  },
  items() { return Object.values(this.state.items).filter(i => !i.deleted); },
  put(item) {
    const prev = this.state.items[item.id];
    const next = normalizeItem({ ...item, updated: Math.max(Date.now(), (prev?.updated ?? 0) + 1) });
    this.state.items[next.id] = next;
    try { this.save(); } catch (e) {
      if (prev) this.state.items[next.id] = prev; else delete this.state.items[next.id];
      throw e;
    }
    return next;
  },
  setGoal(year, goal) {
    this.state.goals[year] = normalizeGoal(String(year), { ...goal, updated: Date.now() });
    this.save();
  },
  merge(incoming) {
    const n = mergeInto(this.state, incoming);
    if (n) this.save();
    return n;
  },
  export() { return { app: 'kronika', version: 1, exported: new Date().toISOString(), ...this.state }; },
};
