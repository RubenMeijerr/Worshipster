// Gedeeld door hoofdscherm en telefoon.
const toastEl = document.getElementById('toast');

// Alle tekst gaat via textContent: namen en titels zijn invoer van buiten.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}
export const button = (label, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, label);
export const header = (...extra) => h('header', {}, h('h1', {}, 'Worshipster'), h('div', { class: 'row' }, extra));

let toastTimer;
export function toast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 7000);
}

let dragging = false;
let waiting = null; // tekenen dat tijdens het slepen binnenkwam

// Vervangt het scherm, maar houdt scrollstand en cursor vast: op elk moment kan een telefoon iets veranderen.
export function show(app, screen) {
  if (dragging) { waiting = [app, screen]; return; }
  const scroll = [...app.querySelectorAll('.dial')].map((d) => d.scrollLeft);
  const old = app.contains(document.activeElement) && document.activeElement.id ? document.activeElement : null;
  const sel = old?.tagName === 'INPUT' && old.type === 'text' ? [old.selectionStart, old.selectionEnd] : null;
  app.replaceChildren(...screen.flat(Infinity).filter(Boolean));
  app.querySelectorAll('.dial').forEach((d, i) => {
    d.scrollLeft = scroll[i] ?? 0;
    // Een geplaatste kaart altijd in beeld houden.
    const piece = d.querySelector('.piece')?.getBoundingClientRect();
    const view = d.getBoundingClientRect();
    if (piece && (piece.left < view.left || piece.right > view.right)) d.scrollLeft += piece.left + piece.width / 2 - view.left - view.width / 2;
  });
  const same = old && document.getElementById(old.id);
  if (same) {
    same.focus({ preventScroll: true });
    if (sel) same.setSelectionRange(...sel);
  }
}

/* ---------- Tijdlijn ---------- */

export function where(cards, i) {
  const [a, b] = [cards[i - 1]?.year, cards[i]?.year];
  return a == null ? `vóór ${b}` : b == null ? `na ${a}` : a === b ? `in ${a}` : `tussen ${a} en ${b}`;
}

const cover = (image) => (image ? h('img', { class: 'cover', src: image, alt: '', draggable: 'false' }) : h('span', { class: 'cover' }));

// De losse kaart volgt je vinger; de dichtstbijzijnde plek licht op en krijgt hem bij loslaten.
function dragStart(event, list, canPick, pick) {
  if (event.button) return;
  const source = event.currentTarget;
  const box = source.getBoundingClientRect();
  const start = { x: event.clientX, y: event.clientY };
  let at = start;
  let ghost = null;
  let near = null;
  let scroller;
  const gaps = [...list.querySelectorAll('.slot')];
  const find = () => {
    let best = Infinity;
    let found = null;
    gaps.forEach((gap, i) => {
      if (!canPick(i)) return;
      const r = gap.getBoundingClientRect();
      const d = Math.hypot(Math.max(r.left - at.x, 0, at.x - r.right), Math.max(r.top - at.y, 0, at.y - r.bottom));
      if (d < best) { best = d; found = i; }
    });
    near = best < 140 ? found : null;
    gaps.forEach((gap, i) => gap.classList.toggle('near', i === near));
  };
  const move = (e) => {
    at = { x: e.clientX, y: e.clientY };
    if (!ghost) {
      if (Math.hypot(at.x - start.x, at.y - start.y) < 6) return;
      dragging = true;
      ghost = source.cloneNode(true);
      ghost.classList.add('ghost');
      ghost.style.width = `${box.width}px`;
      document.body.append(ghost);
      source.classList.add('lifted');
      scroller = setInterval(() => { // aan de rand van het scherm schuift de tijdlijn mee
        const edge = 56;
        window.scrollBy(0, at.y < edge ? -8 : at.y > innerHeight - edge ? 8 : 0);
        const r = list.getBoundingClientRect();
        if (at.y > r.top - 20 && at.y < r.bottom + 40) list.scrollBy(at.x < r.left + edge ? -7 : at.x > r.right - edge ? 7 : 0, 0);
        find();
      }, 16);
    }
    ghost.style.translate = `${box.left + at.x - start.x}px ${box.top + at.y - start.y}px`;
    find();
  };
  const stop = (e) => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', stop);
    removeEventListener('pointercancel', stop);
    clearInterval(scroller);
    ghost?.remove();
    source.classList.remove('lifted');
    gaps.forEach((gap) => gap.classList.remove('near'));
    if (!dragging) return;
    dragging = false;
    const redraw = waiting;
    waiting = null;
    if (e.type === 'pointerup' && near !== null) pick(near);
    else if (redraw) show(...redraw);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
}

// piece = de kaart die je nu plaatst { slot, name, team }; marks = al vastgelegde plekken.
export function dial(cards, { piece = null, marks = [], canPick = () => true, pick } = {}) {
  const list = h('ol', { class: 'dial' });
  const grab = (e) => dragStart(e, list, canPick, pick);
  const slot = (i) => {
    const mark = marks.find((m) => m.slot === i);
    const mine = piece?.slot === i;
    if (mark || mine) {
      const who = mark ?? piece;
      return h('li', { class: 'slot filled' }, h('button', {
        type: 'button', class: mine ? 'piece' : 'piece fixed', style: tint(who.team), disabled: !mine,
        onpointerdown: mine && grab, 'aria-label': `${who.name}: ${where(cards, i)}`, 'aria-pressed': 'true',
      }, h('span', { class: 'cover' }, '?'), h('span', {}, h('strong', {}, who.name), h('small', {}, where(cards, i)))));
    }
    const open = Boolean(piece) && canPick(i);
    return h('li', { class: open ? 'slot open' : 'slot' },
      button(open ? where(cards, i) : '', () => pick(i), { disabled: !open, 'aria-label': `Plaats ${where(cards, i)}` }));
  };
  list.append(slot(0), ...cards.flatMap((c, i) => [
    h('li', { class: 'card' }, cover(c.image), h('b', {}, c.year), h('span', { class: 'what' }, h('span', {}, c.title), h('small', {}, c.artist))),
    slot(i + 1),
  ]));
  return h('div', { class: 'timeline' },
    piece && piece.slot == null && h('div', { class: 'tray' },
      h('div', { class: 'piece', style: tint(piece.team), onpointerdown: grab }, h('span', { class: 'cover' }, '?'), h('strong', {}, piece.name)),
      h('p', {}, 'Sleep de kaart naar de goede plek, of tik op een plek.')),
    list);
}

// Alle andere tijdlijnen in het kort.
export const miniLines = (teams, skip) => teams.length > skip.length && h('section', { class: 'minis' }, h('h3', {}, 'Andere tijdlijnen'),
  teams.map((t, i) => !skip.includes(i) && h('div', { class: 'mini', style: tint(i) }, h('strong', { class: 'team' }, t.name),
    h('ul', {}, t.cards.map((c) => h('li', {}, c.year))))));

export const jokerText = (n) => `${n} ${n === 1 ? 'joker' : 'jokers'}`;

const COLORS = ['#ffb454', '#7cc7e8', '#ff8f73', '#a8d672', '#d9a9f0', '#f1e27a', '#6fd8bd', '#f5a3bd', '#b5b8ff', '#e0b88a', '#c4e8e4', '#ff9fd6'];
export const tint = (team) => `--c:${COLORS[team % COLORS.length]}`;

export const scores = (teams, target, active) => h('ul', { class: 'scores' }, teams.map((t, i) =>
  h('li', { class: i === active ? 'active' : '', style: `${tint(i)};--p:${Math.min(1, t.cards.length / target)}` },
    h('strong', {}, t.name), h('b', {}, `${t.cards.length} van ${target}`), h('small', {}, jokerText(t.jokers)))));

export const timer = (left) => h('p', { id: 'timer', class: left !== null && left <= 5 ? 'timer low' : 'timer' }, left === null ? '' : `${left} s`);

// Radioschaal waarop de naald het jaar zoekt. since = moment van onthullen.
export const elapsed = (since) => `--t:-${Date.now() - since}ms`;
export function tuner(year) {
  const from = Math.min(1950, Math.floor(year / 10) * 10);
  const to = Math.max(2030, Math.ceil(year / 10) * 10);
  const at = (y) => `${((y - from) / (to - from)) * 100}%`;
  const step = to - from > 90 ? 20 : 10;
  const marks = [];
  for (let y = from + step; y < to; y += step) marks.push(h('span', { style: `left:${at(y)}` }, y));
  return h('div', { class: 'tuner', 'aria-hidden': 'true', style: `--to:${at(year)};--years:${(to - from) / 2}` }, marks, h('i'));
}

export const winLights = (winners) => h('div', { class: 'lights', 'aria-hidden': 'true' },
  Array.from({ length: 30 }, (_, i) => h('i', { style: `${tint(i % 3 ? winners[i % winners.length] : i)};--x:${(i * 37) % 100}` })));

export const verdictText = (winner, turn, teams) =>
  winner === null ? 'Mis. Niemand krijgt deze kaart.'
    : winner === turn ? `Goed! De kaart is voor ${teams[winner].name}.`
      : `Gekaapt! De kaart is voor ${teams[winner].name}.`;

export const winText = (winners, teams) =>
  `${winners.map((i) => teams[i].name).join(' en ')} ${winners.length > 1 ? 'winnen' : 'wint'}!`;
