// Het glas-in-lood: kleuren per decennium, het raam van een speler en het roosvenster.
const DECADES = { // kleur van het glas, kleur van de letters
  1950: ['#7a46b8', '#fff'], 1960: ['#c81e45', '#fff'], 1970: ['#f0702c', '#1b1724'], 1980: ['#f28bb0', '#1b1724'],
  1990: ['#25a7b5', '#1b1724'], 2000: ['#2a4fc4', '#fff'], 2010: ['#13805a', '#fff'], 2020: ['#f7b522', '#1b1724'],
};
const GLASS = Object.values(DECADES).map(([color]) => color);
const decade = (year) => DECADES[Math.min(2020, Math.max(1950, Math.floor(year / 10) * 10))];
export const glass = (year) => `--g:${decade(year)[0]};--gi:${decade(year)[1]}`;

// Alleen eigen getallen en kleuren komen in deze opmaak, nooit tekst van buiten.
function svg(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup;
  return t.content.firstElementChild;
}

const ARCH = 'M4 156V66C4 36 26 14 50 4C74 14 96 36 96 66V156Z';
const inArch = ([x, y]) => x > 8 && x < 92 && y < 152 && y > 10 + Math.abs(x - 50) * (y < 66 ? 1.15 : 0);

// Verdeelt de boog in ruitjes (Voronoi, een paar keer gladgestreken). Elke speler heeft een eigen patroon.
const cache = new Map();
function panes(count, seed) {
  const key = `${count}-${seed}`;
  if (cache.has(key)) return cache.get(key);
  let s = seed * 7919 + 17;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  let points = [];
  while (points.length < count) {
    const p = [rnd() * 100, rnd() * 156];
    if (inArch(p)) points.push(p);
  }
  let cells;
  for (let round = 0; round < 7; round++) {
    cells = points.map((p, i) => points.reduce((poly, q, j) => {
      if (i === j) return poly;
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const side = ([x, y]) => (x - mid[0]) * (q[0] - p[0]) + (y - mid[1]) * (q[1] - p[1]);
      return poly.flatMap((a, k) => {
        const b = poly[(k + 1) % poly.length];
        const [da, db] = [side(a), side(b)];
        const cut = [a[0] + (b[0] - a[0]) * (da / (da - db)), a[1] + (b[1] - a[1]) * (da / (da - db))];
        return [...(da <= 0 ? [a] : []), ...(da * db < 0 ? [cut] : [])];
      });
    }, [[4, 66], [14, 36], [30, 17], [50, 4], [70, 17], [86, 36], [96, 66], [96, 156], [4, 156]]));
    points = cells.map((c) => [0, 1].map((d) => c.reduce((sum, v) => sum + v[d], 0) / c.length));
  }
  const order = cells.map((c, i) => [points[i][1], c]).sort((a, b) => b[0] - a[0]) // van onder naar boven
    .map(([, c]) => `M${c.map((v) => v.map((n) => n.toFixed(1)).join(' ')).join('L')}Z`);
  cache.set(key, order);
  return order;
}

// cards: de kaarten van de speler. n = volgorde van winnen, zodat ruitjes op hun plek blijven.
export function windowOf(cards, target, seed, { big = false } = {}) {
  const won = [...cards].sort((a, b) => (a.n ?? 0) - (b.n ?? 0));
  const shapes = panes(Math.max(target, 3), seed + 1);
  const id = `w${seed}${big ? 'b' : ''}`;
  return svg(`<svg class="window" viewBox="0 0 100 160" aria-hidden="true"><defs><clipPath id="${id}"><path d="${ARCH}"/></clipPath></defs>
    <g clip-path="url(#${id})" stroke="var(--lead)" stroke-width="${big ? 2 : 3.4}" stroke-linejoin="round">
    ${shapes.map((d) => `<path class="clear" d="${d}"/>`).join('')}
    ${shapes.map((d, i) => (won[i] ? `<path d="${d}" fill="${decade(won[i].year)[0]}" data-move="${big ? 'win' : 'pane'}" data-i="${i}" data-once="${id}-${i}-${won.length > i}"/>` : '')).join('')}
    </g><path d="${ARCH}" fill="none" stroke="var(--lead)" stroke-width="${big ? 4 : 6}"/></svg>`);
}

// Roosvenster: de afspeelknop. Draait heel langzaam zolang de muziek speelt.
const point = (r, deg) => `${(100 + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)} ${(100 - r * Math.cos((deg * Math.PI) / 180)).toFixed(1)}`;
export function rose() {
  const ring = Array.from({ length: 12 }, (_, k) => {
    const [a, b] = [k * 30, k * 30 + 30];
    return `<path fill="${GLASS[(k * 3) % 8]}" d="M${point(54, a)}L${point(95, a)}A95 95 0 0 1 ${point(95, b)}L${point(54, b)}Z"/>
      <path fill="${GLASS[(k * 3 + 4) % 8]}" d="M${point(56, a + 15)}Q${point(74, a + 2)} ${point(86, a + 15)}Q${point(74, a + 28)} ${point(56, a + 15)}Z"/>`;
  }).join('');
  return svg(`<svg class="rose" viewBox="0 0 200 200" aria-hidden="true" style="--spin:-${Date.now() % 80000}ms"><g stroke="var(--lead)" stroke-width="3.5" stroke-linejoin="round">${ring}</g>
    <circle cx="100" cy="100" r="95" fill="none" stroke="var(--lead)" stroke-width="8"/><circle cx="100" cy="100" r="55" fill="#fff" stroke="var(--lead)" stroke-width="5"/></svg>`);
}

// Zonlicht dat door een raam op de muur valt.
export const sunlight = () => svg(`<svg viewBox="0 0 100 160" aria-hidden="true"><defs><clipPath id="sun"><path d="${ARCH}"/></clipPath></defs><g clip-path="url(#sun)">${panes(16, 5).map((d, i) => `<path d="${d}" fill="${GLASS[(i * 3) % 8]}"/>`).join('')}</g></svg>`);
