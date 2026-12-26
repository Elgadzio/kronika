// Wyszukiwarka tytułów. Bez kluczy: Wikipedia (filmy, gry), TVmaze (seriale), Open Library (książki).
// Z opcjonalnym tokenem TMDB filmy i seriale mają polskie tytuły, plakaty i czas trwania.
const TMDB_KEY = 'kronika.tmdb';
export const tmdbToken = () => localStorage.getItem(TMDB_KEY) || '';
export const setTmdbToken = t => (t ? localStorage.setItem(TMDB_KEY, t) : localStorage.removeItem(TMDB_KEY));

async function getJson(url, params, opts = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
  const res = await fetch(u, opts);
  if (!res.ok) throw new Error(`${u.host}: ${res.status}`);
  return res.json();
}

const yearFrom = s => Number((s || '').match(/\b(1[89]|20)\d{2}\b/)?.[0]) || null;
const creatorFrom = s => (s || '').match(/(?:reż\.|(?:film|directed) by)\s+(.+)$/i)?.[1] || '';
const NOISE = /nagrod|gatunek|ścieżka dźwiękowa|award|genre|soundtrack/i;

/* ---------- Wikipedia ---------- */
const WIKI = {
  film: { pl: { word: 'film', ok: /\bfilm\b/i }, en: { word: 'film', ok: /\bfilm\b/i } },
  game: { pl: { word: 'gra komputerowa', ok: /\bgra\b/i }, en: { word: 'video game', ok: /\bgame\b/i } },
};
const wiki = (lang, params) => getJson(`https://${lang}.wikipedia.org/w/api.php`, {
  action: 'query', format: 'json', formatversion: '2', origin: '*',
  piprop: 'thumbnail', pithumbsize: '330', pilicense: 'any', pilimit: 'max', ...params,
});

async function wikiSearch(lang, type, q) {
  const { word, ok } = WIKI[type][lang];
  const data = await wiki(lang, {
    generator: 'search', gsrsearch: `${q} ${word}`, gsrlimit: '15',
    prop: 'description|pageimages|langlinks', lllang: lang === 'pl' ? 'en' : 'pl', lllimit: 'max',
  });
  return (data.query?.pages || [])
    .sort((a, b) => a.index - b.index)
    .filter(p => ok.test(p.description || p.title) && !NOISE.test(p.description || ''))
    .map(p => ({
      type,
      wikiTitle: p.title,
      other: p.langlinks?.[0]?.title || '',
      title: p.title.replace(/\s*\([^)]*\)$/, ''),
      year: yearFrom(p.description) || yearFrom(p.title.match(/\(([^)]*)\)$/)?.[1]),
      creator: creatorFrom(p.description),
      cover: p.thumbnail?.source || '',
    }));
}

async function searchWiki(type, q) {
  const [pl, en] = await Promise.allSettled([wikiSearch('pl', type, q), wikiSearch('en', type, q)]);
  if (pl.status === 'rejected' && en.status === 'rejected') throw pl.reason;
  const plList = pl.value || [], enList = en.value || [];
  // Polska Wikipedia rzadko ma plakaty, więc okładkę bierzemy z angielskiego odpowiednika.
  const need = plList.filter(r => r.other).map(r => r.other);
  if (need.length) {
    try {
      const data = await wiki('en', { titles: need.join('|'), prop: 'pageimages|description' });
      const byTitle = new Map((data.query?.pages || []).map(p => [p.title, p]));
      plList.forEach(r => {
        const p = byTitle.get(r.other);
        r.cover = p?.thumbnail?.source || r.cover;
        r.year ||= yearFrom(p?.description);
        r.creator ||= creatorFrom(p?.description);
      });
    } catch { /* uzupełnienie jest opcjonalne */ }
  }
  const seen = new Set(plList.map(r => r.other));
  const merged = [...plList, ...enList.filter(r => !seen.has(r.wikiTitle))];
  const query = q.toLowerCase();
  const score = r => {
    const names = [r.title, r.other.replace(/\s*\([^)]*\)$/, '')].map(s => s.toLowerCase());
    return names.includes(query) ? 0 : names.some(s => s.includes(query)) ? 1 : 2;
  };
  const scored = merged.map((r, i) => ({ r, i, s: score(r) })).sort((a, b) => a.s - b.s || a.i - b.i);
  // Luźne skojarzenia pokazujemy tylko wtedy, gdy nic nie pasuje do wpisanego tytułu.
  const exact = scored.filter(x => x.s < 2);
  return (exact.length ? exact : scored).map(x => x.r).slice(0, 15);
}

/* ---------- TVmaze ---------- */
async function searchTvmaze(q) {
  const data = await getJson('https://api.tvmaze.com/search/shows', { q });
  return data.map(({ show: s }) => ({
    type: 'serial', title: s.name, year: yearFrom(s.premiered),
    creator: s.network?.name || s.webChannel?.name || '',
    cover: s.image?.medium?.replace(/^http:/, 'https:') || '',
    epLen: s.averageRuntime || s.runtime || null,
    details: async () => {
      const seasons = await getJson(`https://api.tvmaze.com/shows/${Number(s.id)}/seasons`);
      return { seasons: seasons.map(x => ({ n: x.number, eps: x.episodeOrder })) };
    },
  }));
}

/* ---------- Open Library ---------- */
async function searchBooks(q) {
  const data = await getJson('https://openlibrary.org/search.json', {
    q, limit: '15', lang: 'pl',
    fields: 'title,author_name,first_publish_year,cover_i,number_of_pages_median,editions,editions.title,editions.language,editions.cover_i',
  });
  return data.docs.map(d => {
    const ed = d.editions?.docs?.[0];
    const polish = ed?.language?.includes('pol') ? ed : null;
    const cover = polish?.cover_i > 0 ? polish.cover_i : d.cover_i;
    return {
      type: 'book', title: polish?.title || d.title, year: d.first_publish_year || null,
      creator: (d.author_name || []).slice(0, 3).join(', '),
      cover: cover > 0 ? `https://covers.openlibrary.org/b/id/${cover}-M.jpg` : '',
      size: d.number_of_pages_median || null,
    };
  });
}

/* ---------- TMDB (opcjonalnie) ---------- */
const tmdb = (path, params = {}) => getJson(`https://api.themoviedb.org/3/${path}`, { language: 'pl-PL', ...params },
  { headers: { Authorization: `Bearer ${tmdbToken()}` } });

async function searchTmdb(type, q) {
  const kind = type === 'film' ? 'movie' : 'tv';
  const data = await tmdb(`search/${kind}`, { query: q });
  return data.results.slice(0, 15).map(r => ({
    type, title: r.title || r.name, year: yearFrom(r.release_date || r.first_air_date), creator: '',
    cover: r.poster_path ? `https://image.tmdb.org/t/p/w342${r.poster_path}` : '',
    details: async () => {
      const d = await tmdb(`${kind}/${Number(r.id)}`, { append_to_response: 'credits' });
      return type === 'film'
        ? { size: d.runtime || null, creator: d.credits.crew.filter(c => c.job === 'Director').map(c => c.name).join(', ') }
        : {
            creator: d.created_by.map(c => c.name).join(', ') || d.networks[0]?.name || '',
            epLen: d.episode_run_time[0] || d.last_episode_to_air?.runtime || null,
            seasons: d.seasons.filter(s => s.season_number > 0).map(s => ({ n: s.season_number, eps: s.episode_count })),
          };
    },
  }));
}

export function search(type, q) {
  if ((type === 'film' || type === 'serial') && tmdbToken()) return searchTmdb(type, q);
  if (type === 'serial') return searchTvmaze(q);
  if (type === 'book') return searchBooks(q);
  return searchWiki(type, q);
}
export function sourceName(type) {
  if ((type === 'film' || type === 'serial') && tmdbToken()) return 'TMDB';
  return { film: 'Wikipedia', game: 'Wikipedia', serial: 'TVmaze', book: 'Open Library' }[type];
}
