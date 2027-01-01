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

// Vervangt het scherm, maar houdt scrollstand en cursor vast: op elk moment kan een telefoon iets veranderen.
export function show(app, screen) {
  const scroll = app.querySelector('.dial')?.scrollLeft ?? 0;
  const old = app.contains(document.activeElement) && document.activeElement.id ? document.activeElement : null;
  const sel = old?.tagName === 'INPUT' && old.type === 'text' ? [old.selectionStart, old.selectionEnd] : null;
  app.replaceChildren(...screen.flat(Infinity).filter(Boolean));
  const dialEl = app.querySelector('.dial');
  if (dialEl) dialEl.scrollLeft = scroll;
  const same = old && document.getElementById(old.id);
  if (same) {
    same.focus({ preventScroll: true });
    if (sel) same.setSelectionRange(...sel);
  }
}

// canPick(i) bepaalt welke plekken aan te tikken zijn.
export function dial(cards, { mine = null, mineName = '', mineTeam = 0, steal = null, stealName = '', stealTeam = 0, canPick = () => false, pick } = {}) {
  const slot = (i) => {
    const [a, b] = [cards[i - 1], cards[i]];
    const where = !a ? `vóór ${b.year}` : !b ? `na ${a.year}` : `tussen ${a.year} en ${b.year}`;
    const kind = mine === i ? 'mine' : steal === i ? 'stolen' : '';
    return h('li', { class: 'slot' }, button(
      kind === 'mine' ? mineName : kind ? stealName : '',
      () => pick(i),
      { disabled: !canPick(i), class: kind, style: kind && tint(kind === 'mine' ? mineTeam : stealTeam), 'aria-label': `Plaats ${where}`, 'aria-pressed': String(Boolean(kind)) }));
  };
  return h('ol', { class: 'dial' }, slot(0), cards.flatMap((c, i) => [
    h('li', { class: 'card' }, h('b', {}, c.year), h('span', {}, c.title), h('small', {}, c.artist)),
    slot(i + 1),
  ]));
}

export const jokerText = (n) => `${n} ${n === 1 ? 'joker' : 'jokers'}`;

const COLORS = ['#ffb454', '#7cc7e8', '#ff8f73', '#a8d672', '#d9a9f0', '#f1e27a', '#6fd8bd', '#f5a3bd'];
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
