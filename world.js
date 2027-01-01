// Verbindt de schermen met de speelwereld. Gedeeld door hoofdscherm en telefoon.
import { h, button, where } from './ui.js';
import { isMuted, setMuted } from './sound.js';

let stage = null;
let loading = false;
let latest;         // teken de wereld opnieuw zonder de bediening aan te raken: daar kan iemand in typen
let failed = false; // zonder speelwereld blijft het gewone scherm over
export const worldWorks = () => !failed;
export const revealTime = () => stage?.REVEAL_TIME ?? 0;

const IDLE = { key: 'start', idle: true, team: '', cards: [], marks: [],
  over: [1964, 1977, 1983, 1992, 2005, 2016].map((year) => ({ id: year, year, title: '', artist: '' })) };

// scene: wat er op het toneel staat, of null buiten het spel. redraw: tekent het scherm opnieuw.
export function drawWorld(app, scene, redraw) {
  document.body.classList.toggle('world', !failed);
  document.body.classList.toggle('playing', !failed && Boolean(scene));
  if (failed) return;
  latest = () => drawWorld(app, scene, redraw);
  if (!stage) {
    if (loading) return;
    loading = true;
    import('./stage.js').then(async (module) => {
      await module.start(document.getElementById('stage'));
      stage = module;
      addEventListener('resize', () => latest());
      latest();
    }).catch((err) => { console.error(err); failed = true; redraw(); });
    return;
  }
  if (!scene) return stage.update(IDLE, { top: 60, bottom: innerHeight * 0.9 });
  const top = app.querySelector('.hud-top').getBoundingClientRect().bottom;
  const bottom = app.querySelector('.hud-bottom').getBoundingClientRect().top;
  stage.update({ ...scene, inspect: (card) => inspect(scene, card, redraw) }, { top: top + 10, bottom: Math.max(bottom, top + 200) });
}

// Een hangende lampion bekijken: op de lampion zelf past niet elke titel.
let looking = null;
const moment = (scene) => `${scene.key}-${Boolean(scene.reveal)}-${scene.piece?.slot}`; // sluit vanzelf bij ophangen, onthulling en volgende beurt
function inspect(scene, card, redraw) {
  if (!card && !looking) return;
  looking = card && { card, moment: moment(scene) };
  redraw();
}
export const cardSheet = (scene, redraw) => looking?.moment === moment(scene) && h('div', { class: 'sheet detail', role: 'dialog', 'aria-label': 'Lampion' },
  trackCard(looking.card), button('Sluiten', () => inspect(scene, null, redraw)));
export const cardButtons = (scene, redraw) => h('ul', { class: 'keys' }, scene.cards.map((c) =>
  h('li', {}, button(`Bekijk ${c.year}, ${c.title}, ${c.artist}`, () => inspect(scene, c, redraw), { class: 'look' }))));

// Even bij iemand anders kijken: diens snoer, zonder dat je er iets kunt ophangen.
export const peekScene = (team) => ({ key: `kijk-${team.name}`, team: team.name, cards: team.cards, marks: [], playing: false });
export const peekBottom = (team, mine, back) => [h('h2', {}, mine ? 'Jouw snoer' : `Snoer van ${team.name}`),
  h('div', { class: 'acts' }, button('Terug naar het spel', back, { class: 'primary' }))];

export const playersBar = (teams, { target, active, you, peek, onPeek }) => h('ul', { class: 'players' }, teams.map((t, i) =>
  h('li', {}, h('button', { type: 'button', class: i === active ? 'active' : '', 'aria-pressed': String(peek === i), title: `Bekijk het snoer van ${t.name}`, onclick: () => onPeek(peek === i ? null : i) },
    h('strong', {}, t.name), h('span', {}, `${t.cards.length}/${target}`), h('small', {}, `${i === you ? 'Jij, ' : ''}${t.jokers === 1 ? '1 joker' : `${t.jokers} jokers`}`)))));

export const soundButton = (redraw) => button(isMuted() ? 'Geluidjes uit' : 'Geluidjes aan', () => { setMuted(!isMuted()); redraw(); });

// De plekken staan er ook als gewone knoppen in, voor toetsenbord en schermlezer.
export const slotButtons = (scene) => h('ul', { class: 'keys' }, Array.from({ length: scene.cards.length + 1 }, (_, i) => scene.piece && scene.canPick(i) &&
  h('li', { class: 'slot' }, button(`Plaats ${where(scene.cards, i)}`, () => scene.pick(i), { 'aria-pressed': String(scene.piece.slot === i) }))));

export const trackCard = (t, ...extra) => h('div', { class: 'track' }, t.image && h('img', { src: t.image, alt: '' }),
  h('div', {}, h('h2', {}, t.title), h('p', {}, t.artist, ', ', h('b', { class: 'year' }, t.year)), extra));
