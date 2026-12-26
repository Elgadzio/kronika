// Obrazek z podsumowaniem roku (1080x1920, format relacji), rysowany lokalnie.
import { TYPES } from './store.js';
import { fmt, plural, MONTHS } from './stats.js';

const COLORS = { film: '#338ced', serial: '#e76624', book: '#00a888', game: '#d28e05' };
const FONT = '-apple-system, system-ui, "Segoe UI", sans-serif';

export function drawSummary(s) {
  const c = document.createElement('canvas');
  c.width = 1080; c.height = 1920;
  const g = c.getContext('2d');
  const text = (t, x, y, size, { weight = 400, color = '#efefef', align = 'left', max = 920 } = {}) => {
    g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align;
    let out = String(t);
    while (out.length > 1 && g.measureText(out).width > max) out = out.slice(0, -2).trimEnd() + '…';
    g.fillText(out, x, y);
  };
  g.fillStyle = '#17141f'; g.fillRect(0, 0, 1080, 1920);
  text('Mój rok', 80, 170, 56, { color: '#b9aef5', weight: 600 });
  text(s.year, 72, 370, 220, { weight: 800 });
  text(`${s.total} ${plural(s.total, ['ukończony tytuł', 'ukończone tytuły', 'ukończonych tytułów'])}`, 80, 460, 52, { color: '#c9c5d6' });

  Object.keys(TYPES).forEach((t, i) => {
    const x = 80 + (i % 2) * 470, y = 530 + Math.floor(i / 2) * 230;
    g.fillStyle = '#25212f'; g.beginPath(); g.roundRect(x, y, 450, 205, 28); g.fill();
    g.fillStyle = COLORS[t]; g.beginPath(); g.roundRect(x + 32, y + 36, 12, 133, 6); g.fill();
    text(s.counts[t], x + 74, y + 122, 100, { weight: 700, max: 340 });
    text(plural(s.counts[t], TYPES[t].forms), x + 74, y + 170, 38, { color: '#c9c5d6', max: 340 });
  });

  let y = 1090;
  if (s.top.length) {
    text('Najlepiej ocenione', 80, y, 44, { weight: 700 });
    s.top.slice(0, 5).forEach((item, i) => {
      const row = y + 78 + i * 76;
      g.fillStyle = COLORS[item.type]; g.beginPath(); g.arc(96, row - 14, 13, 0, 7); g.fill();
      text(item.title, 130, row, 44, { max: 740 });
      text(`${fmt(item.rating)}/10`, 1000, row, 44, { weight: 700, align: 'right' });
    });
    y += 78 + Math.min(5, s.top.length) * 76 + 40;
  }
  const facts = [
    s.minutes && `${fmt(Math.round(s.minutes / 60))} godz. przed ekranem`,
    s.pages && `${fmt(s.pages)} ${plural(s.pages, ['strona', 'strony', 'stron'])}`,
    s.peakMonths.length === 1 && `najlepszy miesiąc: ${MONTHS[s.peakMonths[0]]}`,
  ].filter(Boolean);
  facts.forEach((f, i) => text(f, 80, y + 20 + i * 62, 44, { color: '#c9c5d6' }));
  text('Kronika', 80, 1850, 36, { color: '#8f89a3', weight: 600 });
  return c;
}

export const toBlob = canvas => new Promise((ok, no) => canvas.toBlob(b => (b ? ok(b) : no(new Error('Nie udało się utworzyć obrazka'))), 'image/png'));

export async function shareOrDownload(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
