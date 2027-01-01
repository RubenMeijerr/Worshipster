// Gedeeld door hoofdscherm en telefoon.
import { glass, windowOf, rose, sunlight } from './glass.js';
import { fits } from './game.js';

document.getElementById('sun')?.append(sunlight());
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
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 5000);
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
    const piece = (d.querySelector('.fresh') ?? d.querySelector('.piece:not(.fixed)') ?? d.querySelector('.piece'))?.getBoundingClientRect();
    const view = d.getBoundingClientRect();
    if (piece && (piece.left < view.left || piece.right > view.right)) d.scrollLeft += piece.left + piece.width / 2 - view.left - view.width / 2;
  });
  enter(app);
  const same = old && document.getElementById(old.id);
  if (same) {
    same.focus({ preventScroll: true });
    if (sel) same.setSelectionRange(...sel);
  }
}

/* ---------- Beweging ---------- */

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const MOVES = {
  pane: [[{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0.35, offset: 0.5 }, { opacity: 1 }], { duration: 1100 }],
  win: [[{ opacity: 0 }, { opacity: 1 }], { duration: 500, fill: 'backwards' }],
  settle: [[{ transform: 'translateY(-14px) scale(1.06)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1.3)' }],
  slam: [[{ transform: 'translateY(-60vh) rotate(-9deg)' }, { transform: 'rotate(3deg)', offset: 0.7 }, { transform: 'none' }], { duration: 480, easing: 'ease-in' }],
};
// Het scherm wordt vaak opnieuw getekend; elke beweging mag maar één keer.
const seen = new Set();
let first = true;
function enter(app) {
  app.querySelectorAll('[data-once]').forEach((el) => {
    const { once, move, i } = el.dataset;
    if (seen.has(once)) return;
    seen.add(once);
    if (calm.matches || (first && move !== 'win')) return;
    const [frames, options] = MOVES[move];
    el.animate(frames, { ...options, delay: move === 'win' ? 300 + i * 170 : 0 });
  });
  if (app.querySelector('.scores')) first = false;
}

const FLIGHT = 2300;
export const elapsed = (since) => `--t:-${Date.now() - since}ms`;

// Onthulling: de kaart komt los van de gekozen plek, draait om en vliegt naar de plek waar hij echt hoort.
export function fly(app, since) {
  document.querySelectorAll('.flyer').forEach((el) => el.remove());
  const card = app.querySelector('.card.fresh');
  const time = Date.now() - since;
  if (!card || calm.matches || time > FLIGHT) return;
  const to = card.getBoundingClientRect();
  const from = (app.querySelector('.piece.origin') ?? card).getBoundingClientRect();
  const room = (x) => Math.min(innerWidth - to.width * 1.2, Math.max(to.width * 0.2, x));
  const dx = room(from.left) - to.left;
  const mid = (room(from.left) + room(to.left)) / 2 - to.left;
  const back = h('div', { class: 'card face', style: card.getAttribute('style') }, [...card.cloneNode(true).childNodes]);
  const inner = h('div', { class: 'turn' }, h('div', { class: 'face front' }, '?'), back);
  const flyer = h('div', { class: 'flyer', 'aria-hidden': 'true', style: `left:${to.left}px;top:${to.top}px;width:${to.width}px;height:${to.height}px` }, inner);
  document.body.append(flyer);
  card.style.visibility = 'hidden';
  const options = { duration: FLIGHT, fill: 'both' };
  const path = flyer.animate([
    { transform: `translate(${dx}px,0)`, easing: 'ease-out' },
    { transform: `translate(${dx}px,-16px) scale(1.3)`, offset: 0.2 },
    { transform: `translate(${dx}px,-16px) scale(1.3)`, offset: 0.55, easing: 'cubic-bezier(.5,0,.2,1)' },
    { transform: `translate(${mid}px,-46px) scale(1.24)`, offset: 0.74, easing: 'cubic-bezier(.4,0,.9,.6)' },
    { transform: 'none', offset: 0.93 }, { transform: 'scale(.96)', offset: 0.96 }, { transform: 'none' }], options);
  const turn = inner.animate([{ transform: 'rotateY(0)' }, { transform: 'rotateY(0)', offset: 0.22, easing: 'cubic-bezier(.5,0,.3,1)' },
    { transform: 'rotateY(180deg)', offset: 0.46 }, { transform: 'rotateY(180deg)' }], options);
  path.currentTime = turn.currentTime = time;
  path.onfinish = () => { flyer.remove(); card.style.visibility = ''; };
}

/* ---------- Tijdlijn ---------- */

export function where(cards, i) {
  const [a, b] = [cards[i - 1]?.year, cards[i]?.year];
  return a == null ? `vóór ${b}` : b == null ? `na ${a}` : a === b ? `in ${a}` : `tussen ${a} en ${b}`;
}

const arch = (...inside) => h('span', { class: 'arch' }, h('span', {}, inside));
export const cover = (image) => arch(image && h('img', { src: image, alt: '', draggable: 'false', loading: 'lazy' }));
const cardInside = (c) => [cover(c.image), h('b', {}, c.year), h('span', { class: 'what' }, h('span', {}, c.title), h('small', {}, c.artist))];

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

// Waar de onthulde kaart echt hoort. Bij gelijke jaren telt de plek die iemand goed koos.
const trueSlot = (cards, year, marks) => marks.map((m) => m.slot).find((i) => fits(cards, i, year))
  ?? Array.from({ length: cards.length + 1 }, (_, i) => i).find((i) => fits(cards, i, year));

// piece = de kaart die je nu plaatst { slot, name, team, key }; marks = al vastgelegde plekken;
// fresh = de onthulde kaart { card, won }.
export function dial(cards, { piece = null, marks = [], fresh = null, canPick = () => true, pick } = {}) {
  const list = h('ol', { class: 'dial' });
  const grab = (e) => dragStart(e, list, canPick, pick);
  const home = fresh && trueSlot(cards, fresh.card.year, marks);
  const slot = (i) => {
    if (fresh && i === home) return h('li', { class: fresh.won ? 'card fresh' : 'card fresh lost', style: glass(fresh.card.year) }, cardInside(fresh.card));
    const mark = marks.find((m) => m.slot === i);
    const mine = piece?.slot === i;
    if (mark || mine) {
      const who = mark ?? piece;
      return h('li', { class: 'slot filled' }, h('button', {
        type: 'button', class: ['piece', !mine && 'fixed', who.thief && 'thief', who === marks[0] && !who.thief && 'origin'].filter(Boolean).join(' '), disabled: !mine,
        'data-move': who.thief && mark ? 'slam' : 'settle', 'data-once': `${who.key}-${who.name}-${i}-${Boolean(who.thief && mark)}`,
        onpointerdown: mine && grab, 'aria-label': `${who.name}: ${where(cards, i)}`, 'aria-pressed': 'true',
      }, arch('?'), h('span', {}, h('strong', {}, who.name), h('small', {}, where(cards, i)))));
    }
    const open = Boolean(piece) && canPick(i);
    return h('li', { class: open ? 'slot open' : 'slot' },
      button(open ? where(cards, i) : '', () => pick(i), { disabled: !open, 'aria-label': `Plaats ${where(cards, i)}` }));
  };
  list.append(slot(0), ...cards.flatMap((c, i) => [
    h('li', { class: 'card', style: glass(c.year) }, cardInside(c)),
    slot(i + 1),
  ]));
  return h('div', { class: 'timeline' },
    piece && piece.slot == null && h('div', { class: 'tray' },
      h('div', { class: piece.thief ? 'piece thief' : 'piece', onpointerdown: grab }, arch('?'), h('strong', {}, piece.name)),
      h('p', {}, 'Sleep de kaart naar de goede plek, of tik op een plek.')),
    list);
}

// Alle andere tijdlijnen in het kort.
export const miniLines = (teams, skip) => teams.length > skip.length && h('section', { class: 'minis' }, h('h3', {}, 'Andere tijdlijnen'),
  teams.map((t, i) => !skip.includes(i) && h('div', { class: 'mini' }, h('strong', {}, t.name),
    h('ul', {}, t.cards.map((c) => h('li', { style: glass(c.year) }, c.year))))));

export const jokerText = (n) => `${n} ${n === 1 ? 'joker' : 'jokers'}`;

// Elke speler bouwt een raam: één ruitje per gewonnen kaart.
export const scores = (teams, target, active) => h('ul', { class: 'scores' }, teams.map((t, i) =>
  h('li', { class: i === active ? 'active' : '' }, windowOf(t.cards, target, i),
    h('div', {}, h('strong', {}, t.name), h('span', {}, `${t.cards.length} van ${target}`), h('small', {}, jokerText(t.jokers))))));

export const roseButton = (playing, onclick, props = {}) =>
  h('button', { type: 'button', class: playing ? 'play on' : 'play', onclick, ...props }, rose(), h('span', {}, playing ? 'Pauze' : 'Speel af'));

export const timer = (left) => h('p', { id: 'timer', class: left !== null && left <= 5 ? 'timer low' : 'timer' }, left === null ? '' : `${left} s`);

export const winScreen = (winners, teams, target) => h('section', { class: 'won' },
  h('h2', {}, winText(winners, teams)),
  h('div', { class: 'glory' }, winners.map((i) => h('div', {}, windowOf(teams[i].cards, target, i, { big: true }), h('div', { class: 'cast', 'aria-hidden': 'true' }, windowOf(teams[i].cards, target, i))))));

export const verdictText = (winner, turn, teams) =>
  winner === null ? 'Mis. Niemand krijgt deze kaart.'
    : winner === turn ? `Goed! De kaart is voor ${teams[winner].name}.`
      : `Gekaapt! De kaart is voor ${teams[winner].name}.`;

export const winText = (winners, teams) =>
  `${winners.map((i) => teams[i].name).join(' en ')} ${winners.length > 1 ? 'winnen' : 'wint'}!`;
