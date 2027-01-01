// Controleert een getypte titel en artiest, met ruimte voor typefouten.
import { cleanTitle, norm } from './years.js';

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

const plain = (s) => norm(s.replace(/^(the|de|het)\s+/i, ''));
const close = (guess, answer) => {
  const [a, b] = [plain(guess), plain(answer)];
  return a.length > 0 && distance(a, b) <= Math.floor(b.length / 5);
};

export function guessIsRight(guess, track) {
  if (!guess?.title || !guess?.artist) return false;
  const titles = [cleanTitle(track.title), cleanTitle(track.title).replace(/\s*[([].*$/, '')];
  return titles.some((t) => t && close(guess.title, t))
    && [track.artist, ...track.artist.split(', ')].some((a) => close(guess.artist, a));
}
