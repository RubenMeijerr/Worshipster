// Scherm van een medespeler. Kent alleen wat het hoofdscherm stuurt; geen Spotify-login nodig.
import { joinRoom, cleanCode } from './net.js';
import { h, button, header, toast, show, dial, scores, verdictText, winText, jokerText } from './ui.js';

const app = document.getElementById('app');
const code = cleanCode(new URLSearchParams(location.search).get('kamer'));
const KEY = `gl.guest.${code}`;
let name = localStorage.getItem(KEY) || '';
let view = null;
let status = 'Verbinden…';
let guess = { title: '', artist: '' };
let turnKey = '';
let room;

const send = (type, data = {}) => room?.send({ type, ...data });
const join = (value) => {
  name = value.trim().slice(0, 24);
  if (!name) return toast('Vul eerst je naam in.');
  send('join', { name });
};

function joinScreen() {
  const input = h('input', { id: 'name', type: 'text', value: name, maxlength: 24, autocomplete: 'off', oninput: (e) => { name = e.target.value; } });
  return h('section', { class: 'narrow' },
    h('h2', {}, 'Doe mee'),
    view.lobby && view.teams.length < 8 && h('form', { onsubmit: (e) => { e.preventDefault(); join(input.value); } },
      h('label', { for: 'name' }, 'Jouw naam of teamnaam'), input, h('button', { class: 'primary' }, 'Meedoen')),
    view.teams.length > 0 && [h('h3', {}, 'Of sluit je aan bij'),
      h('div', { class: 'row' }, view.teams.map((t) => button(t.name, () => join(t.name))))]);
}

function turnScreen(me) {
  const team = view.teams[view.turn];
  const myTurn = view.you === view.turn;
  const mayPlay = button(view.playing ? 'Pauze' : 'Speel af', () => send('play'), { disabled: view.busy });
  const marks = { mine: view.slot, mineName: team.name, steal: view.steal?.slot, stealName: view.steal && view.teams[view.steal.team].name };
  let body;
  let pickable = () => false;
  let pick;
  if (view.phase === 'listen' && myTurn) {
    pickable = () => !view.busy;
    pick = (slot) => send('slot', { slot });
    const field = (key, label) => h('div', {}, h('label', { for: key }, label),
      h('input', { id: key, type: 'text', maxlength: 100, autocomplete: 'off', value: guess[key], oninput: (e) => { guess[key] = e.target.value; } }));
    body = [h('h2', {}, 'Jij bent aan de beurt'),
      h('p', {}, view.slot === null ? 'Luister en tik hieronder op de juiste plek in je tijdlijn.' : 'Plek gekozen. Je kunt nog wisselen.'),
      h('div', { class: 'cols' }, field('title', 'Titel raden'), field('artist', 'Artiest raden')),
      h('p', { class: 'hint' }, 'Raden hoeft niet. Allebei goed levert een joker op.'),
      h('div', { class: 'row' },
        button('Zet vast', () => send('lock', { guess }), { class: 'primary', disabled: view.slot === null || view.busy }),
        mayPlay,
        button('Ander nummer (1 joker)', () => send('skip'), { disabled: me.jokers < 1 || view.busy }))];
  } else if (view.phase === 'listen') {
    body = [h('h2', {}, `${team.name} is aan de beurt`), h('p', {}, 'Luister mee. Straks kun je kapen als je denkt dat de plek fout is.')];
  } else if (view.phase === 'steal') {
    const canSteal = !myTurn && !view.steal && me.jokers > 0 && !view.busy;
    pickable = (i) => canSteal && i !== view.slot;
    pick = (slot) => send('steal', { slot });
    body = [h('h2', {}, view.steal ? `${view.teams[view.steal.team].name} kaapt` : canSteal ? 'Kapen?' : 'Wil iemand kapen?'),
      h('p', {}, canSteal ? 'Denk je dat de plek fout is? Tik op de goede plek. Dat kost 1 joker.' : view.steal || myTurn ? 'Klaar voor de onthulling.' : 'Je hebt geen jokers om te kapen.'),
      myTurn && h('div', { class: 'row' }, button('Onthul', () => send('reveal'), { class: 'primary', disabled: view.busy }))];
  } else {
    const t = view.track;
    body = [h('p', { class: 'year' }, t.year), h('h2', {}, t.title), h('p', {}, t.artist),
      h('p', { class: view.winner === null ? 'verdict' : 'verdict good', role: 'status' }, verdictText(view.winner, view.turn, view.teams)),
      view.namedIt && h('p', {}, `${team.name} wist titel en artiest: 1 joker erbij.`),
      myTurn && h('div', { class: 'row' }, button('Volgende beurt', () => send('next'), { class: 'primary' }), mayPlay)];
  }
  return [h('div', { class: 'panel single' }, h('div', {}, body)),
    h('h3', {}, myTurn ? 'Jouw tijdlijn' : `Tijdlijn van ${team.name}`),
    dial(team.cards, { ...marks, canPick: pickable, pick }),
    !myTurn && [h('h3', {}, 'Jouw tijdlijn'), dial(me.cards)]];
}

function render() {
  const bar = status && h('p', { class: 'warn', role: 'status' }, status);
  if (!view) return show(app, [header(), bar]);
  const me = view.teams[view.you];
  if (!me) return show(app, [header(), bar, joinScreen()]);
  const top = header(h('span', {}, me.name), view.lobby && button('Wissel', () => send('leave')));
  if (view.lobby) {
    return show(app, [top, bar, h('section', {}, h('h2', {}, 'Je doet mee'),
      h('p', {}, 'Wacht tot het spel start op het hoofdscherm.'),
      h('h3', {}, 'Spelers'), h('ul', {}, view.teams.map((t) => h('li', {}, t.name))))]);
  }
  const over = view.phase === 'over';
  show(app, [top, bar, scores(view.teams, view.target, over ? -1 : view.turn),
    over ? [h('h2', { class: 'big' }, winText(view.winners, view.teams)), h('h3', {}, `Jouw tijdlijn, ${jokerText(me.jokers)} over`), dial(me.cards)] : turnScreen(me)].flat(3));
}

render();
if (code.length !== 5) {
  status = 'Deze link klopt niet. Scan de QR-code opnieuw.';
  render();
} else {
  joinRoom(code, {
    open() { status = ''; send('join', { name: localStorage.getItem(KEY) ?? '', back: true }); render(); },
    status(text) { status = text; render(); },
    message(data) {
      if (data.type === 'error') return toast(data.text);
      if (data.type !== 'view') return;
      view = data.view;
      status = '';
      if (view.key !== turnKey) { turnKey = view.key; guess = { title: '', artist: '' }; }
      const mine = view.teams[view.you];
      if (mine) localStorage.setItem(KEY, mine.name); else localStorage.removeItem(KEY);
      render();
    },
  }).then((r) => { room = r; }, (err) => { status = err.message; render(); });
}
