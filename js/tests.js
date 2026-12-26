// Otwórz tests.html w przeglądarce. Testy nie dotykają Twoich danych.
import { mergeInto, emptyState, normalizeItem, validDate } from './store.js';
import { yearStats, plural, years } from './stats.js';
import { syncOnce } from './onedrive.js';

const out = [];
async function test(name, fn) {
  try { await fn(); out.push(`OK    ${name}`); } catch (e) { out.push(`BŁĄD  ${name}: ${e.message}`); }
}
const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} zamiast ${JSON.stringify(b)}`); };
const item = (id, o = {}) => normalizeItem({ id, type: 'film', title: id, status: 'done', updated: 1, ...o });
const fin = (date, amount) => ({ id: date + amount, date, amount });

await test('daty', () => {
  eq(['2026-02-30', '2026-02-28', '2025', '', 'x'].map(validDate), ['', '2026-02-28', '2025', '', '']);
});
await test('odmiana', () => eq([1, 2, 5, 12, 22, 112].map(n => plural(n, ['a', 'b', 'c'])), ['a', 'b', 'c', 'c', 'b', 'c']));
await test('podsumowanie roku', () => {
  const items = [
    item('F', { rating: 8, finishes: [fin('2026-01-02', 120), fin('2025-05-05', 120)] }),
    item('S', { type: 'serial', epLen: 30, rating: 9, finishes: [fin('2026-01-10', 10), fin('2026-03-01', 8)] }),
    item('K', { type: 'book', finishes: [fin('2026', 300)] }),
    item('G', { type: 'game', rating: 6, finishes: [fin('2026-12-31', 12.5), fin('', 5)] }),
  ];
  const s = yearStats(items, 2026);
  eq(s.counts, { film: 1, serial: 2, book: 1, game: 1 });
  eq([s.total, s.previous, s.undated, s.pages, s.episodes], [5, 1, 1, 300, 18]);
  eq(s.minutes, 120 + 18 * 30 + 750);
  eq(s.monthTotals, [2, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  eq(s.peakMonths, [0]);
  eq(s.top.map(i => i.id), ['S', 'F', 'G']);
  eq(Math.round(s.average * 100), 767);
  eq(years(items), ['2026', '2025']);
});
await test('scalanie: wygrywa nowsza zmiana, usunięcie nie wraca', () => {
  const st = emptyState();
  mergeInto(st, { items: { a: item('a', { title: 'nowe', updated: 5 }), b: item('b', { updated: 9, deleted: true }) } });
  eq(mergeInto(st, { items: { a: item('a', { title: 'stare', updated: 3 }), b: item('b', { updated: 2 }) } }), 0);
  eq([st.items.a.title, st.items.b.deleted], ['nowe', true]);
});
await test('import odrzuca niebezpieczne wartości', () => {
  const x = normalizeItem({ id: 'x', type: 'constructor', status: 'toString', cover: 'javascript:alert(1)', rating: 99, finishes: 'nie' });
  eq([x.type, x.status, x.cover, x.rating, x.finishes], ['film', 'plan', '', null, []]);
  eq(normalizeItem(null), null);
});
await test('synchronizacja dwóch urządzeń zbiega się i zatrzymuje', async () => {
  const files = {}; let tag = 0, writes = 0;
  const api = {
    list: async () => Object.entries(files).map(([name, f]) => ({ name, eTag: f.eTag })),
    read: async n => JSON.parse(files[n].text),
    write: async (n, d) => { writes++; files[n] = { text: JSON.stringify(d), eTag: String(++tag) }; },
  };
  const device = () => ({
    state: emptyState(), rev: 0,
    add(i) { this.state.items[i.id] = i; this.rev++; },
    merge(d) { const n = mergeInto(this.state, d); if (n) this.rev++; return n; },
    export() { return structuredClone(this.state); },
  });
  const pc = device(), tel = device(); let mp = {}, mt = {};
  pc.add(item('a')); tel.add(item('b'));
  for (let i = 0; i < 3; i++) { mp = (await syncOnce(pc, api, 'pc', mp)).memo; mt = (await syncOnce(tel, api, 'tel', mt)).memo; }
  eq([Object.keys(pc.state.items).sort(), Object.keys(tel.state.items).sort()], [['a', 'b'], ['a', 'b']]);
  const before = writes;
  mp = (await syncOnce(pc, api, 'pc', mp)).memo; mt = (await syncOnce(tel, api, 'tel', mt)).memo;
  eq(writes, before);
});
document.getElementById('out').textContent = out.join('\n');
