import { TYPES, STATUSES, store, uid, today, validDate } from './store.js';
import { MONTHS, MONTHS_SHORT, plural, fmt, years, yearStats, allFinishes, countsByType } from './stats.js';
import { search, sourceName, tmdbToken, setTmdbToken } from './sources.js';
import * as od from './onedrive.js';
import { drawSummary, toBlob, shareOrDownload } from './share.js';

const $ = (s, el = document) => el.querySelector(s);
const view = $('#view'), sheet = $('#sheet'), tip = $('#tip'), toastEl = $('#toast');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const typeKeys = Object.keys(TYPES);

const ui = { tab: 'library', type: '', status: '', q: '', sort: 'recent', year: null, syncing: false, syncError: '', needLogin: false };
let draft = null;      // edytowany tytuł
let finder = null;     // stan wyszukiwarki

/* ---------- drobiazgi ---------- */
function toast(msg, action, fn) {
  clearTimeout(toast.t);
  toastEl.innerHTML = `<div><span>${esc(msg)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}</div>`;
  if (action) $('button', toastEl).onclick = () => { toastEl.innerHTML = ''; fn(); };
  // Modalny <dialog> zasłania resztę strony, więc komunikat musi być wtedy w nim.
  (sheet.open ? sheet : document.body).append(toastEl);
  toast.t = setTimeout(() => { toastEl.innerHTML = ''; }, action ? 7000 : 4000);
}
const showDate = d => (d.length === 10 ? `${Number(d.slice(8))} ${MONTHS_SHORT[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : d || 'bez daty');
const lastFinish = i => i.finishes.reduce((m, f) => (f.date > m ? f.date : m), '');
const cover = i => `<span class="cover t-${i.type}">${i.cover
  ? `<img src="${esc(i.cover)}" alt="" loading="lazy" data-letter="${esc(i.title[0] || '?')}">` : esc((i.title[0] || '?').toUpperCase())}</span>`;
document.addEventListener('error', e => {
  if (e.target.matches?.('.cover img')) e.target.replaceWith(e.target.dataset.letter.toUpperCase());
}, true);
const chip = (act, v, on, label, type) =>
  `<button type="button" class="chip${type ? ` t-${type}` : ''}" data-act="${act}" data-v="${v}" aria-pressed="${on}">${type ? '<i class="dot"></i>' : ''}${label}</button>`;

/* ---------- biblioteka ---------- */
function itemRow(i) {
  const last = lastFinish(i);
  const label = i.status === 'done' ? showDate(last) : STATUSES[i.status];
  const info = [label, i.year, i.creator].filter(Boolean).map(esc).join(' · ');
  const right = i.status === 'plan' || i.status === 'now'
    ? `<button class="check" data-act="finish" data-id="${esc(i.id)}" aria-label="Oznacz jako ukończone: ${esc(i.title)}"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>`
    : i.rating ? `<span class="score" aria-label="Ocena ${fmt(i.rating)} na 10">${fmt(i.rating)}</span>` : '';
  return `<div class="item"><button class="open" data-act="edit" data-id="${esc(i.id)}">${cover(i)}
    <span class="meta"><b>${i.fav ? '♥ ' : ''}${esc(i.title)}</b><small class="t-${i.type}"><i class="dot"></i><span>${TYPES[i.type].one} · ${info}</span></small></span></button>${right}</div>`;
}

function listHtml() {
  const q = ui.q.trim().toLowerCase();
  const list = store.items().filter(i => (!ui.type || i.type === ui.type) && (!ui.status || i.status === ui.status)
    && (!q || `${i.title} ${i.creator} ${i.notes}`.toLowerCase().includes(q)));
  if (!store.items().length) {
    return `<div class="empty"><h2>Co ostatnio obejrzałeś, przeczytałeś lub przeszedłeś?</h2>
      <p class="muted">Dodaj pierwszy tytuł. Z zapisanych dat powstanie podsumowanie roku.</p>
      <button class="btn primary" data-act="add">Dodaj tytuł</button></div>`;
  }
  if (!list.length) return '<div class="empty"><p class="muted">Nic nie pasuje do tych filtrów.</p><button class="btn" data-act="clear">Wyczyść filtry</button></div>';
  if (ui.sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title, 'pl'));
  else if (ui.sort === 'rating') list.sort((a, b) => (b.rating || 0) - (a.rating || 0) || a.title.localeCompare(b.title, 'pl'));
  else {
    const groups = new Map([['W trakcie', []], ['W planach', []]]);
    list.sort((a, b) => lastFinish(b).localeCompare(lastFinish(a)) || b.created - a.created);
    for (const i of list) {
      const g = i.status === 'done' ? lastFinish(i).slice(0, 4) || 'Bez daty' : STATUSES[i.status];
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(i);
    }
    const drop = groups.get(STATUSES.drop);
    if (drop) { groups.delete(STATUSES.drop); groups.set(STATUSES.drop, drop); }
    return [...groups].filter(([, l]) => l.length)
      .map(([g, l]) => `<h2 class="group">${g} <span>${l.length}</span></h2><div class="items">${l.map(itemRow).join('')}</div>`).join('');
  }
  return `<div class="items">${list.map(itemRow).join('')}</div>`;
}

function renderLibrary() {
  view.innerHTML = `<div class="head"><h1>Biblioteka</h1></div>
    <div class="chips">${chip('type', '', !ui.type, 'Wszystko')}${typeKeys.map(t => chip('type', t, ui.type === t, TYPES[t].many, t)).join('')}</div>
    <div class="chips">${chip('status', '', !ui.status, 'Każdy status')}${Object.entries(STATUSES).map(([k, v]) => chip('status', k, ui.status === k, v)).join('')}</div>
    <div class="filters"><input type="search" id="q" placeholder="Szukaj w bibliotece" aria-label="Szukaj w bibliotece" value="${esc(ui.q)}">
      <select id="sort" aria-label="Sortowanie">${[['recent', 'Najnowsze'], ['title', 'Tytuł'], ['rating', 'Ocena']]
        .map(([k, v]) => `<option value="${k}"${ui.sort === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
    <div id="list">${listHtml()}</div>`;
}

/* ---------- podsumowanie ---------- */
function scale(max) {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000].find(s => max / s <= 4) || Math.ceil(max / 4);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks = []; for (let v = 0; v <= top; v += step) ticks.push(v);
  return { top, ticks };
}
const axes = ({ top, ticks }) => ({
  y: `<div class="yaxis" aria-hidden="true">${ticks.map(v => `<span style="bottom:${v / top * 100}%">${v}</span>`).join('')}</div>`,
  grid: ticks.slice(1).map(v => `<i style="bottom:${v / top * 100}%"></i>`).join(''),
});

function monthChart(s) {
  const sc = scale(s.peak), ax = axes(sc);
  const cols = s.months.map((m, i) => {
    const parts = typeKeys.filter(t => m[t]);
    const label = [`${MONTHS[i]}: ${s.monthTotals[i]}`, ...parts.map(t => `${TYPES[t].many}: ${m[t]}`)].join('\n');
    // Odstępy 2 px odejmujemy od segmentów, żeby wysokość kolumny odpowiadała skali.
    return `<div class="col" tabindex="0" role="img" aria-label="${esc(label.replace(/\n/g, ', '))}" data-tip="${esc(label)}">${parts
      .map((t, j) => `<b class="t-${t}" style="height:calc(${m[t] / sc.top * 100}% - ${j ? 2 : 0}px)"></b>`).join('')}</div>`;
  }).join('');
  return `<div class="legend">${typeKeys.map(t => `<span class="t-${t}"><i class="dot"></i>${TYPES[t].many}</span>`).join('')}</div>
    <div class="chart">${ax.y}<div class="plot">${ax.grid}${cols}</div><div class="xaxis months" aria-hidden="true">${MONTHS_SHORT.map(m => `<span>${m}</span>`).join('')}</div></div>
    ${s.undated ? `<p class="small muted" style="margin:12px 0 0">Bez dokładnej daty, więc poza wykresem: ${s.undated}</p>` : ''}
    <details><summary>Pokaż jako tabelę</summary><div class="scroll"><table><thead><tr><th>Miesiąc</th>${typeKeys.map(t => `<th>${TYPES[t].many}</th>`).join('')}<th>Razem</th></tr></thead>
    <tbody>${s.months.map((m, i) => `<tr><th>${MONTHS[i]}</th>${typeKeys.map(t => `<td>${m[t]}</td>`).join('')}<td>${s.monthTotals[i]}</td></tr>`).join('')}</tbody></table></div></details>`;
}

function ratingChart(s) {
  const sc = scale(Math.max(...s.histogram)), ax = axes(sc);
  return `<div class="chart hist">${ax.y}<div class="plot">${ax.grid}${s.histogram.map((n, i) => {
    const label = `Ocena ${i + 1}: ${n} ${plural(n, ['tytuł', 'tytuły', 'tytułów'])}`;
    return `<div class="col" tabindex="0" role="img" aria-label="${label}" data-tip="${label}">${n ? `<b style="height:${n / sc.top * 100}%"></b>` : ''}</div>`;
  }).join('')}</div><div class="xaxis" aria-hidden="true">${s.histogram.map((_, i) => `<span>${i + 1}</span>`).join('')}</div></div>`;
}

function hours(min) {
  const h = Math.round(min / 60);
  return h >= 48 ? `${fmt(h)} godz. (${fmt(Math.round(h / 2.4) / 10)} doby)` : `${fmt(h)} godz.`;
}

function renderYear() {
  const items = store.items();
  const now = today().slice(0, 4);
  const list = [...new Set([now, ...years(items)])].sort().reverse();
  if (!ui.year || (ui.year !== 'all' && !list.includes(ui.year))) ui.year = now;
  const picker = `<div class="chips">${list.map(y => chip('year', y, ui.year === y, y)).join('')}${chip('year', 'all', ui.year === 'all', 'Wszystkie lata')}</div>`;

  if (ui.year === 'all') {
    const all = allFinishes(items);
    const c = countsByType(all);
    const row = (name, k) => `<tr><th>${name}</th>${typeKeys.map(t => `<td>${k[t]}</td>`).join('')}<td><b>${typeKeys.reduce((a, t) => a + k[t], 0)}</b></td></tr>`;
    const none = all.filter(x => !x.f.date);
    view.innerHTML = `<div class="head"><h1>Wszystkie lata</h1></div>${picker}<div class="card"><div class="scroll"><table><thead><tr><th>Rok</th>${typeKeys.map(t => `<th>${TYPES[t].many}</th>`).join('')}<th>Razem</th></tr></thead><tbody>
      ${years(items).map(y => row(y, countsByType(all.filter(x => x.f.date.startsWith(y))))).join('')}${none.length ? row('Bez daty', countsByType(none)) : ''}${row('Razem', c)}</tbody></table></div></div>`;
    return;
  }

  const s = yearStats(items, ui.year);
  const goal = store.state.goals[ui.year] || {};
  const tiles = typeKeys.map(t => `<div class="card tile t-${t}"><span class="l"><i class="dot"></i>${TYPES[t].many}</span><strong>${s.counts[t]}</strong>${s.uniqueCounts[t] < s.counts[t]
    ? `<span class="small muted">${t === 'serial' ? 'Licząc sezony osobno, różnych' : 'Z powtórkami, różnych'}: ${s.uniqueCounts[t]}</span>` : ''}${goal[t]
    ? `<div class="meter" role="img" aria-label="Cel: ${s.counts[t]} z ${goal[t]}"><i style="width:${Math.min(100, s.counts[t] / goal[t] * 100)}%"></i></div><span class="small muted">${s.counts[t] >= goal[t] ? 'Cel osiągnięty' : 'Cel'}: ${goal[t]}</span>` : ''}</div>`).join('');
  const head = `<div class="head"><h1>Rok ${ui.year}</h1><button class="btn" data-act="goals">Cele roku</button></div>${picker}`;
  if (!s.total) {
    view.innerHTML = `${head}<div class="tiles">${tiles}</div><div class="empty"><p class="muted">W ${ui.year} roku nic jeszcze nie jest ukończone.</p><button class="btn primary" data-act="add">Dodaj tytuł</button></div>`;
    return;
  }
  const name = (x, extra = '') => x && `${esc(x.item.title)}${extra}`;
  const facts = [
    s.minutes && ['Czas przy filmach, serialach i grach', hours(s.minutes)],
    s.pages && ['Przeczytane strony', fmt(s.pages)],
    s.episodes && ['Obejrzane odcinki', fmt(s.episodes)],
    s.average && ['Średnia ocena', `${fmt(s.average)} / 10`],
    s.peakMonths.length && s.peakMonths.length < 4 && ['Najbardziej aktywny miesiąc', `${s.peakMonths.map(m => MONTHS[m]).join(', ')} (${s.peak})`],
    s.longestFilm && ['Najdłuższy film', name(s.longestFilm, ` (${fmt(s.longestFilm.f.amount)} min)`)],
    s.longestBook && ['Najgrubsza książka', name(s.longestBook, ` (${fmt(s.longestBook.f.amount)} str.)`)],
    s.longestGame && ['Najdłuższa gra', name(s.longestGame, ` (${fmt(s.longestGame.f.amount)} godz.)`)],
    s.first && ['Pierwszy tytuł roku', name(s.first, `, ${showDate(s.first.f.date)}`)],
    s.last && [ui.year === now ? 'Ostatnio ukończone' : 'Ostatni tytuł roku', name(s.last, `, ${showDate(s.last.f.date)}`)],
  ].filter(Boolean);
  view.innerHTML = `${head}<div class="dash">
    <section class="card hero wide"><div><strong>${s.total}</strong><span class="muted">${plural(s.total, ['ukończony tytuł', 'ukończone tytuły', 'ukończonych tytułów'])}${s.previous ? `, w ${ui.year - 1}: ${s.previous}` : ''}</span></div>
      <button class="btn primary" data-act="share">Obrazek z podsumowaniem</button></section>
    <div class="tiles wide">${tiles}</div>
    <section class="card wide"><h2>Miesiąc po miesiącu</h2>${monthChart(s)}</section>
    ${s.top.length ? `<section class="card"><h2>Najlepiej ocenione</h2><ol class="rank">${s.top.slice(0, 5).map(i =>
      `<li><button data-act="edit" data-id="${esc(i.id)}">${cover(i)}<span class="meta"><b>${esc(i.title)}</b><small class="t-${i.type}"><i class="dot"></i><span>${TYPES[i.type].one}</span></small></span><span class="score">${fmt(i.rating)}</span></button></li>`).join('')}</ol></section>` : ''}
    <section class="card"><h2>Rok w liczbach</h2><dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section>
    ${s.rated ? `<section class="card wide"><h2>Jak oceniałeś</h2>${ratingChart(s)}</section>` : ''}
  </div>`;
}

/* ---------- ustawienia ---------- */
function renderSettings() {
  const at = od.lastSync();
  const syncBody = !od.isConfigured()
    ? '<p class="muted small">Synchronizacja nie jest jeszcze skonfigurowana. Dane są tylko w tej przeglądarce. Jednorazową konfigurację opisuje README aplikacji; do tego czasu przenoś dane kopią zapasową.</p>'
    : !od.isConnected() || ui.needLogin
      ? `<p class="muted small">${ui.needLogin ? 'Sesja wygasła. Dane są bezpieczne na urządzeniu, zaloguj się, żeby znów je synchronizować.' : 'Połącz to urządzenie, żeby mieć te same dane na komputerze i telefonie.'}</p><button class="btn primary" data-act="login">Połącz z OneDrive</button>`
      : `<p class="muted small">${ui.syncing ? 'Synchronizuję…' : ui.syncError ? esc(ui.syncError) : at ? `Ostatnia synchronizacja: ${new Date(at).toLocaleString('pl-PL')}` : 'Połączono.'}</p>
         <div class="row"><button class="btn" data-act="sync"${ui.syncing ? ' disabled' : ''}>Synchronizuj teraz</button><button class="btn plain" data-act="logout">Odłącz</button></div>`;
  view.innerHTML = `<div class="settings"><h1>Ustawienia</h1>
    <section class="card"><h2>Synchronizacja przez OneDrive</h2>${syncBody}</section>
    <section class="card"><h2>Kopia zapasowa</h2><p class="muted small">Plik JSON z całą biblioteką. Wczytanie kopii scala ją z obecnymi danymi, niczego nie kasuje.</p>
      <div class="row"><button class="btn" data-act="export">Zapisz kopię</button><button class="btn" data-act="import">Wczytaj kopię</button><input type="file" id="file" accept=".json,application/json" hidden></div></section>
    <section class="card"><h2>Polskie dane filmów i seriali</h2><p class="muted small">Opcjonalnie. Z darmowym tokenem TMDB („API Read Access Token”) wyszukiwarka podaje polskie tytuły, plakaty, czas trwania i twórców. Token zostaje na tym urządzeniu.</p>
      <label class="f">Token TMDB<input id="tmdb" type="password" autocomplete="off" value="${esc(tmdbToken())}"></label><div class="row" style="margin-top:10px"><button class="btn" data-act="tmdb">Zapisz token</button></div></section>
    <section class="card"><h2>Na iPhonie</h2><p class="muted small" style="margin:0">Otwórz stronę w Safari, wybierz Udostępnij, potem „Do ekranu początkowego”. Zrób to przed dodaniem tytułów: ikona i karta Safari mają osobne dane.</p></section>
    <p class="muted small">Wyszukiwarka korzysta z Wikipedii, TVmaze, Open Library i opcjonalnie TMDB (aplikacja używa API TMDB, ale nie jest przez TMDB wspierana ani certyfikowana). Trafia tam tylko wpisywany tytuł.</p></div>`;
}

function render() {
  document.querySelectorAll('.tabs [data-act=tab]').forEach(b => (b.dataset.v === ui.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  tip.classList.remove('on');
  ({ library: renderLibrary, year: renderYear, settings: renderSettings })[ui.tab]();
}

/* ---------- okno: wyszukiwanie ---------- */
function openSheet(html) {
  sheet.innerHTML = html;
  if (!sheet.open) sheet.showModal();
}
const sheetHead = title => `<div class="sheet-head"><h2 id="sheet-title">${title}</h2><button type="button" class="btn plain" data-act="close">Anuluj</button></div>`;

function openFinder(type = ui.type || 'film') {
  draft = null;
  finder = { type, q: '', results: null, busy: false, error: '', seq: 0 };
  openSheet(`${sheetHead('Dodaj tytuł')}<div class="sheet-body"><div class="chips" id="ftypes"></div>
    <input type="search" id="fq" aria-label="Szukaj tytułu" enterkeyhint="search" autocomplete="off"><div id="fres"></div></div>`);
  renderFinder();
  $('#fq').focus();
}
function renderFinder() {
  const f = finder;
  $('#ftypes').innerHTML = typeKeys.map(t => chip('ftype', t, f.type === t, TYPES[t].one, t)).join('');
  $('#fq').placeholder = { film: 'Tytuł filmu', serial: tmdbToken() ? 'Tytuł serialu' : 'Tytuł serialu, najlepiej oryginalny', book: 'Tytuł lub autor', game: 'Tytuł gry' }[f.type];
  const manual = f.q.trim() ? `<button class="btn" data-act="manual">Dodaj ręcznie „${esc(f.q.trim().slice(0, 40))}”</button>` : '<button class="btn" data-act="manual">Wpisz dane ręcznie</button>';
  let body = '';
  if (f.busy) body = '<p class="muted">Szukam…</p>';
  else if (f.error) body = `<p>${esc(f.error)}</p>`;
  else if (f.results?.length) body = `<div class="items" style="margin-bottom:14px">${f.results.map((r, i) =>
    `<div class="item"><button class="open" data-act="pick" data-v="${i}">${cover(r)}<span class="meta"><b>${esc(r.title)}</b><small><span>${[r.year, r.creator].filter(Boolean).map(esc).join(' · ')}</span></small></span></button></div>`).join('')}</div>
    <p class="muted small">Źródło: ${sourceName(f.type)}</p>`;
  else if (f.results) body = '<p class="muted">Brak wyników. Spróbuj oryginalnego tytułu albo dodaj ręcznie.</p>';
  $('#fres').innerHTML = body + manual;
}
async function runSearch() {
  const f = finder, seq = ++f.seq, q = f.q.trim();
  if (q.length < 2) { Object.assign(f, { results: null, busy: false, error: '' }); return renderFinder(); }
  Object.assign(f, { busy: true, error: '' }); renderFinder();
  let results = null, error = '';
  try { results = await search(f.type, q); } catch (e) {
    console.warn(e);
    error = navigator.onLine ? 'Wyszukiwarka nie odpowiada. Spróbuj ponownie albo dodaj tytuł ręcznie.' : 'Brak internetu. Tytuł możesz dodać ręcznie.';
  }
  if (finder !== f || f.seq !== seq || !$('#fres')) return;
  Object.assign(f, { results, error, busy: false }); renderFinder();
}

/* ---------- okno: edycja ---------- */
const defaultAmount = d => (d.type === 'serial' ? d.seasons.reduce((a, s) => a + (s.eps || 0), 0) || null : d.size || null);
const newFinish = d => ({ id: uid(), date: today(), prec: 'day', label: '', amount: defaultAmount(d), auto: true });

function openForm(item, isNew = false) {
  finder = null;
  draft = structuredClone({
    id: uid(), title: '', year: null, creator: '', cover: '', rating: null, fav: false, notes: '', epLen: null, size: null,
    seasons: [], finishes: [], created: Date.now(), ...item,
  });
  delete draft.details;
  draft.isNew = isNew;
  draft.finishes.forEach(f => { f.prec = f.date.length === 10 ? 'day' : f.date ? 'year' : 'none'; });
  if (draft.status === 'done' && !draft.finishes.length) draft.finishes.push(newFinish(draft));
  renderForm(true);
}

function renderForm(top = false) {
  const d = draft, t = TYPES[d.type];
  const pos = top ? 0 : $('.sheet-body', sheet)?.scrollTop || 0;
  const finishes = d.finishes.map(f => `<div class="finish" data-fid="${esc(f.id)}">
      <div class="two"><label class="f">Kiedy<select data-f="prec">${[['day', 'Dokładna data'], ['year', 'Tylko rok'], ['none', 'Nie pamiętam']]
        .map(([k, v]) => `<option value="${k}"${f.prec === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      ${f.prec === 'day' ? `<label class="f">Data<input type="date" data-f="date" value="${f.date.length === 10 ? f.date : ''}"></label>`
        : f.prec === 'year' ? `<label class="f">Rok<input type="number" inputmode="numeric" min="1900" max="2100" data-f="date" value="${f.date.slice(0, 4)}"></label>` : '<span></span>'}
      <label class="f">${d.type === 'serial' ? 'Sezon' : 'Dopisek'}<input data-f="label" ${d.type === 'serial' && d.seasons.length ? 'list="seasons"' : ''} placeholder="${d.type === 'serial' ? 'np. Sezon 2' : 'np. powtórka'}" value="${esc(f.label)}"></label>
      <label class="f">${t.amount}<input inputmode="decimal" data-f="amount" value="${f.amount ?? ''}"></label></div>
      <div><button type="button" class="btn danger" data-act="fdel" data-v="${esc(f.id)}">Usuń ten wpis</button></div></div>`).join('');
  openSheet(`${sheetHead(d.isNew ? 'Nowy tytuł' : 'Edycja')}<div class="sheet-body">
    <div class="chips">${typeKeys.map(k => chip('dtype', k, d.type === k, TYPES[k].one, k)).join('')}</div>
    <label class="f">Tytuł<input id="d-title" value="${esc(d.title)}" autocomplete="off"></label>
    <div class="two"><label class="f">${t.creator}<input id="d-creator" value="${esc(d.creator)}" autocomplete="off"></label>
      <label class="f">Rok premiery<input id="d-year" inputmode="numeric" value="${d.year ?? ''}"></label></div>
    <div class="chips">${Object.entries(STATUSES).map(([k, v]) => chip('dstatus', k, d.status === k, v)).join('')}</div>
    ${d.type === 'serial' ? `<label class="f">Długość odcinka (min)<input id="d-epLen" inputmode="numeric" value="${d.epLen ?? ''}"></label><datalist id="seasons">${d.seasons.map(s => `<option value="Sezon ${s.n}">`).join('')}</datalist>` : ''}
    ${d.status !== 'plan' || d.finishes.length ? `${finishes}<div><button type="button" class="btn" data-act="fadd">${d.type === 'serial' ? 'Dodaj ukończony sezon' : d.finishes.length ? 'Dodaj kolejne ukończenie' : 'Dodaj datę ukończenia'}</button></div>` : ''}
    <div><span class="small muted">Ocena</span><div class="rating" style="margin-top:4px">${Array.from({ length: 10 }, (_, i) => `<button type="button" data-act="rate" data-v="${i + 1}" aria-pressed="${Math.round(d.rating || 0) === i + 1}">${i + 1}</button>`).join('')}</div></div>
    <label class="fav"><input type="checkbox" id="d-fav"${d.fav ? ' checked' : ''}>Ulubione</label>
    <label class="f">Notatki<textarea id="d-notes">${esc(d.notes)}</textarea></label>
    <label class="f">Adres okładki (https)<input id="d-cover" type="url" value="${esc(d.cover)}" autocomplete="off"></label>
  </div><div class="sheet-foot">${d.isNew ? '' : '<button type="button" class="btn danger" data-act="delete">Usuń</button>'}<button type="button" class="btn primary" data-act="save">Zapisz</button></div>`);
  $('.sheet-body', sheet).scrollTop = pos;
}

/** Przepisuje pola formularza do `draft` (przed przerysowaniem lub zapisem). */
function readForm() {
  const d = draft;
  for (const k of ['title', 'creator', 'year', 'epLen', 'notes', 'cover']) { const el = $(`#d-${k}`); if (el) d[k] = el.value.trim(); }
  d.fav = $('#d-fav').checked;
  sheet.querySelectorAll('[data-fid]').forEach(row => {
    const f = d.finishes.find(x => x.id === row.dataset.fid);
    row.querySelectorAll('[data-f]').forEach(el => { f[el.dataset.f] = el.value.trim(); });
  });
}

function saveForm() {
  readForm();
  const d = draft;
  if (!d.title) { toast('Wpisz tytuł.'); return $('#d-title').focus(); }
  const badNumber = v => v !== '' && v != null && !/^\d+([.,]\d+)?$/.test(v);
  if (badNumber(d.year) || badNumber(d.epLen) || d.finishes.some(f => badNumber(f.amount))) return toast('Rok, długość i czas muszą być liczbami.');
  for (const f of d.finishes) {
    if (f.prec === 'none') f.date = '';
    else if (!validDate(f.date) || f.date.length !== (f.prec === 'day' ? 10 : 4)) return toast('Uzupełnij datę ukończenia albo wybierz „Nie pamiętam”.');
  }
  if (d.cover && !/^https:\/\//.test(d.cover)) return toast('Adres okładki musi zaczynać się od https://');
  if (d.status === 'done' && !d.finishes.length) d.finishes.push({ id: uid(), date: '' });
  try { store.put(d); } catch (e) { console.error(e); return toast('Nie udało się zapisać: brak miejsca w pamięci przeglądarki.'); }
  navigator.storage?.persist?.();
  closeSheet();
  toast('Zapisano.');
}
function closeSheet() {
  toastEl.innerHTML = '';
  document.body.append(toastEl);
  if (sheet.open) sheet.close();
  sheet.innerHTML = ''; draft = finder = null;
  render();
}
// Zamknięcie klawiszem Esc lub gestem; zdarzenie jest asynchroniczne, więc okno mogło już otworzyć się ponownie.
sheet.addEventListener('close', () => { if (!sheet.open && sheet.innerHTML) closeSheet(); });

function openGoals() {
  const g = store.state.goals[ui.year] || {};
  openSheet(`${sheetHead(`Cele na ${ui.year}`)}<div class="sheet-body"><p class="muted small" style="margin:0">Ile chcesz ukończyć w tym roku? Puste pole oznacza brak celu.</p><div class="two">${typeKeys
    .map(t => `<label class="f">${TYPES[t].many}<input inputmode="numeric" data-goal="${t}" value="${g[t] || ''}"></label>`).join('')}</div></div>
    <div class="sheet-foot"><button type="button" class="btn primary" data-act="savegoals">Zapisz cele</button></div>`);
}

/* ---------- synchronizacja ---------- */
let syncTimer;
async function runSync(manual = false) {
  if (!od.isConfigured() || !od.isConnected() || !navigator.onLine) { if (manual) toast('Brak połączenia z internetem.'); return; }
  ui.syncing = true; ui.syncError = '';
  if (ui.tab === 'settings') render();
  try {
    await od.sync(store);
    ui.needLogin = false;
    if (manual) toast('Zsynchronizowano.');
  } catch (e) {
    console.warn(e);
    if (e instanceof od.LoginNeeded) {
      if (!sheet.open && !manual && od.trySilentSignIn()) return;
      ui.needLogin = true;
      toast('Sesja OneDrive wygasła.', 'Połącz', () => od.signIn());
    } else ui.syncError = `Nie udało się zsynchronizować. ${e.message}`;
  } finally {
    ui.syncing = false;
    if (ui.tab === 'settings') render();
  }
}
store.listeners.add(() => {
  // Nie przerysowujemy widoku pod otwartym oknem ani w trakcie pisania.
  if (!sheet.open && !view.contains(document.activeElement)) render();
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, 3000);
});
addEventListener('online', () => runSync());
document.addEventListener('visibilitychange', () => { if (!document.hidden) runSync(); });
// Zmiana w innej karcie tej samej przeglądarki.
addEventListener('storage', e => { if (e.key === 'kronika.data') { store.load(); if (!sheet.open) render(); } });

/* ---------- akcje ---------- */
const actions = {
  tab(b) { ui.tab = b.dataset.v; render(); scrollTo(0, 0); },
  add() { openFinder(); },
  type(b) { ui.type = b.dataset.v; render(); },
  status(b) { ui.status = b.dataset.v; render(); },
  year(b) { ui.year = b.dataset.v; render(); },
  clear() { Object.assign(ui, { type: '', status: '', q: '' }); render(); },
  close() { closeSheet(); },
  ftype(b) { finder.type = b.dataset.v; finder.results = null; runSearch(); },
  manual() { openForm({ type: finder.type, title: finder.q.trim(), status: 'done' }, true); },
  async pick(b) {
    const r = finder.results[b.dataset.v];
    const { details, wikiTitle, other, ...base } = r;
    openForm({ ...base, status: 'done' }, true);
    if (!details) return;
    const d = draft;
    let extra;
    try { extra = await details(); } catch (e) { return console.warn('Brak szczegółów', e); }
    if (draft !== d) return;
    readForm();
    for (const [k, v] of Object.entries(extra)) if (v && (!d[k] || (Array.isArray(d[k]) && !d[k].length))) d[k] = v;
    d.finishes.forEach(f => { if (f.auto && !f.amount && !f.label) f.amount = defaultAmount(d); });
    renderForm();
  },
  edit(b) { openForm(store.state.items[b.dataset.id]); },
  finish(b) {
    openForm({ ...store.state.items[b.dataset.id], status: 'done' });
    if (!draft.finishes.some(f => f.date === today())) { if (!draft.finishes.at(-1)?.auto) draft.finishes.push(newFinish(draft)); renderForm(true); }
  },
  dtype(b) { readForm(); draft.type = b.dataset.v; renderForm(); },
  dstatus(b) {
    readForm(); draft.status = b.dataset.v;
    if (draft.status === 'done' && !draft.finishes.length) draft.finishes.push(newFinish(draft));
    // Domyślna data dzisiejsza nie może zostać przy tytule, który nie jest ukończony.
    if (draft.status !== 'done') draft.finishes = draft.finishes.filter(f => !f.auto);
    renderForm();
  },
  fadd() { readForm(); draft.finishes.push({ ...newFinish(draft), auto: false }); renderForm(); },
  fdel(b) { readForm(); draft.finishes = draft.finishes.filter(f => f.id !== b.dataset.v); renderForm(); },
  rate(b) { readForm(); const v = Number(b.dataset.v); draft.rating = draft.rating === v ? null : v; renderForm(); },
  save: saveForm,
  delete() {
    const item = store.state.items[draft.id];
    store.put({ ...item, deleted: true });
    closeSheet();
    toast(`Usunięto „${item.title}”.`, 'Cofnij', () => { store.put({ ...item, deleted: false }); render(); });
  },
  goals: openGoals,
  savegoals() {
    const g = {};
    for (const el of sheet.querySelectorAll('[data-goal]')) {
      if (el.value.trim() && !/^\d{1,4}$/.test(el.value.trim())) return toast('Cel musi być liczbą całkowitą.');
      g[el.dataset.goal] = el.value.trim();
    }
    store.setGoal(ui.year, g); closeSheet();
  },
  async share() {
    try { await shareOrDownload(await toBlob(drawSummary(yearStats(store.items(), ui.year))), `kronika-${ui.year}.png`); }
    catch (e) { console.error(e); toast('Nie udało się utworzyć obrazka.'); }
  },
  login() { od.signIn(); },
  logout() { od.signOut(); ui.needLogin = false; render(); toast('Odłączono. Dane zostają na tym urządzeniu.'); },
  sync() { runSync(true); },
  export() { shareOrDownload(new Blob([JSON.stringify(store.export(), null, 1)], { type: 'application/json' }), `kronika-${today()}.json`); },
  import() { $('#file').click(); },
  tmdb() { setTmdbToken($('#tmdb').value.trim()); toast(tmdbToken() ? 'Token zapisany.' : 'Token usunięty.'); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) actions[b.dataset.act]?.(b);
});

let searchTimer;
document.addEventListener('input', e => {
  if (e.target.id === 'q') { ui.q = e.target.value; $('#list').innerHTML = listHtml(); }
  if (e.target.id === 'fq') { finder.q = e.target.value; clearTimeout(searchTimer); searchTimer = setTimeout(() => finder && runSearch(), 450); }
});
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.id === 'sort') { ui.sort = el.value; $('#list').innerHTML = listHtml(); }
  if (el.id === 'file' && el.files[0]) {
    try {
      const data = JSON.parse(await el.files[0].text());
      if (!['kronika', 'odhaczone'].includes(data.app) || typeof data.items !== 'object') throw new Error('nieznany format');
      const n = store.merge(data);
      render(); toast(n ? `Wczytano zmiany: ${n}.` : 'Kopia nie zawiera nowszych danych.');
    } catch (err) { console.warn(err); toast('To nie jest poprawna kopia zapasowa Kroniki.'); }
    el.value = '';
  }
  if (el.dataset.f === 'prec') {
    readForm();
    const f = draft.finishes.find(x => x.id === el.closest('[data-fid]').dataset.fid);
    f.date = f.prec === 'day' ? today() : f.prec === 'year' ? (f.date || today()).slice(0, 4) : '';
    renderForm();
  }
  if (el.dataset.f === 'label' && draft?.type === 'serial') {
    const n = el.value.match(/^\s*(?:sezon|s)?\s*(\d+)\s*$/i)?.[1];
    const season = n && draft.seasons.find(s => s.n === Number(n));
    if (season?.eps) $('[data-f=amount]', el.closest('[data-fid]')).value = season.eps;
  }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.isComposing) {
    if (e.target.id === 'fq') { clearTimeout(searchTimer); e.target.blur(); runSearch(); }
    else if (draft && e.target.matches('#sheet input')) { e.preventDefault(); saveForm(); }
  }
});

function showTip(el) {
  if (!el) return tip.classList.remove('on');
  tip.textContent = el.dataset.tip;
  const r = el.getBoundingClientRect(), w = tip.offsetWidth;
  tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
  tip.style.top = `${Math.max(8, r.top - tip.offsetHeight + 10)}px`;
  tip.classList.add('on');
}
document.addEventListener('pointerover', e => showTip(e.target.closest?.('[data-tip]')));
document.addEventListener('focusin', e => showTip(e.target.closest?.('[data-tip]')));
addEventListener('scroll', () => showTip(null), { passive: true });

/* ---------- start ---------- */
store.load();
render();
(async () => {
  try {
    if (await od.handleRedirect()) { ui.tab = 'settings'; render(); }
  } catch (e) { console.error(e); toast(e.message); }
  runSync();
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
