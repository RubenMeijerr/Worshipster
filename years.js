// Spotify geeft het jaar van het álbum. Bij remasters en verzamelalbums klopt dat niet,
// dus zoeken we bij MusicBrainz de eerste uitgave op. Eigen correcties gaan altijd voor.
const KEY = 'gl.years';
const cache = JSON.parse(localStorage.getItem(KEY) || '{}');
const pending = new Map();
let queue = Promise.resolve();

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function cleanTitle(title) {
  return title
    .replace(/\s+-\s+.*(remaster|version|edit|mix|mono|stereo|live|from ).*$/i, '')
    .replace(/\s*[([](feat|ft|with|remaster|\d{4} remaster|.*version|.*edit)\b.*?[)\]]/gi, '')
    .trim();
}

export const norm = (s) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, 'and').replace(/[^\p{L}\p{N}]/gu, '');

export function earliestYear(recordings, title, artist) {
  const years = recordings
    .filter((r) => norm(cleanTitle(r.title)) === norm(title))
    .filter((r) => r['artist-credit']?.some((c) => norm(c.name) === norm(artist)))
    .map((r) => parseInt(r['first-release-date'], 10))
    .filter((y) => y >= 1900);
  return years.length ? Math.min(...years) : null;
}

export function saveYear(id, year) {
  cache[id] = year;
  localStorage.setItem(KEY, JSON.stringify(cache));
}

async function lookup(track) {
  const title = cleanTitle(track.title);
  const quote = (s) => `"${s.replace(/["\\]/g, '\\$&')}"`;
  const query = `recording:${quote(title)} AND artist:${quote(track.mainArtist)}`;
  const res = await fetch(
    `https://musicbrainz.org/ws/2/recording?fmt=json&limit=100&query=${encodeURIComponent(query)}`,
    { signal: AbortSignal.timeout(6000) },
  );
  if (!res.ok) throw new Error(`MusicBrainz ${res.status}`);
  const found = earliestYear((await res.json()).recordings ?? [], title, track.mainArtist);
  return found ? Math.min(found, track.year) : track.year;
}

// Eén verzoek tegelijk, met pauze: MusicBrainz staat ongeveer één verzoek per seconde toe.
export function resolveYear(track, useLookup) {
  if (cache[track.id]) return Promise.resolve(cache[track.id]);
  if (!useLookup) return Promise.resolve(track.year);
  if (!pending.has(track.id)) {
    const job = queue.then(() => lookup(track)).then(
      (year) => {
        if (!cache[track.id]) saveYear(track.id, year);
        return cache[track.id];
      },
      () => track.year,
    ).finally(() => pending.delete(track.id));
    pending.set(track.id, job);
    queue = job.then(() => wait(1100));
  }
  return pending.get(track.id);
}
