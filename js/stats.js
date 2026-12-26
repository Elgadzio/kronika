import { TYPES } from './store.js';

export const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
export const MONTHS_SHORT = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];

export function plural(n, [one, few, many]) {
  if (n === 1) return one;
  const d = n % 10, h = n % 100;
  return d >= 2 && d <= 4 && !(h >= 12 && h <= 14) ? few : many;
}
export const fmt = n => new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 }).format(n);

const zero = () => Object.fromEntries(Object.keys(TYPES).map(t => [t, 0]));

/** Czas jednego ukończenia w minutach (książki liczymy w stronach, nie w czasie). */
export function minutes(item, f) {
  if (!f.amount) return 0;
  if (item.type === 'film') return f.amount;
  if (item.type === 'serial') return f.amount * (item.epLen || 0);
  if (item.type === 'game') return f.amount * 60;
  return 0;
}

export function allFinishes(items) {
  return items.flatMap(item => item.finishes.map(f => ({ item, f })));
}

export function years(items) {
  return [...new Set(allFinishes(items).map(x => x.f.date.slice(0, 4)).filter(Boolean))].sort().reverse();
}

export function countsByType(finishes) {
  const c = zero();
  for (const { item } of finishes) c[item.type]++;
  return c;
}

export function yearStats(items, year) {
  const y = String(year);
  const all = allFinishes(items);
  const list = all.filter(x => x.f.date.slice(0, 4) === y).sort((a, b) => a.f.date.localeCompare(b.f.date));
  const months = Array.from({ length: 12 }, zero);
  let undated = 0, mins = 0, pages = 0, episodes = 0;
  for (const { item, f } of list) {
    if (f.date.length === 10) months[Number(f.date.slice(5, 7)) - 1][item.type]++;
    else undated++;
    mins += minutes(item, f);
    if (item.type === 'book') pages += f.amount || 0;
    if (item.type === 'serial') episodes += f.amount || 0;
  }
  const monthTotals = months.map(m => Object.values(m).reduce((a, b) => a + b, 0));
  const peak = Math.max(...monthTotals);
  const unique = [...new Map(list.map(x => [x.item.id, x.item])).values()];
  const rated = unique.filter(i => i.rating);
  const histogram = Array(10).fill(0);
  rated.forEach(i => histogram[Math.round(i.rating) - 1]++);
  const top = [...rated].sort((a, b) => b.rating - a.rating || b.fav - a.fav || a.title.localeCompare(b.title, 'pl'));
  const biggest = type => list.filter(x => x.item.type === type && x.f.amount)
    .reduce((m, x) => (!m || x.f.amount > m.f.amount ? x : m), null);
  const dated = list.filter(x => x.f.date.length === 10);
  return {
    year: y, list, total: list.length, counts: countsByType(list),
    uniqueCounts: countsByType(unique.map(item => ({ item }))), months, monthTotals, undated,
    minutes: mins, pages, episodes,
    average: rated.length ? rated.reduce((s, i) => s + i.rating, 0) / rated.length : null,
    rated: rated.length, histogram, top,
    topByType: Object.fromEntries(Object.keys(TYPES).map(t => [t, top.find(i => i.type === t) || null])),
    peakMonths: peak ? monthTotals.flatMap((n, i) => (n === peak ? [i] : [])) : [], peak,
    longestFilm: biggest('film'), longestBook: biggest('book'), longestGame: biggest('game'),
    first: dated[0] || null, last: dated.length > 1 ? dated.at(-1) : null,
    previous: all.filter(x => x.f.date.slice(0, 4) === String(Number(y) - 1)).length,
  };
}
