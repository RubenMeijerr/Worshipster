// Scherm van een medespeler. Kent alleen wat het hoofdscherm stuurt; geen Spotify-login nodig.
import { joinRoom, cleanCode } from './net.js';
import { h, button, header, toast, show, dial, where, miniLines, scores, verdictText, winText, jokerText, tint, timer, tuner, elapsed, winLights } from './ui.js';

const app = document.getElementById('app');
const code = cleanCode(new URLSearchParams(location.search).get('kamer'));
const KEY = `gl.guest.${code}`;
let name = localStorage.getItem(KEY) || '';
let view = null;
let status = 'Verbinden…';
let guess = { title: '', artist: '' };
let turnKey = '';
let room;
let left = null;
let revealedAt = 0;
let typing;
let stealSlot = null; // gekozen kaapplek, nog niet vastgelegd
let link = '';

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
    view.lobby && h('form', { onsubmit: (e) => { e.preventDefault(); join(input.value); } },
      h('label', { for: 'name' }, view.solo ? 'Jouw naam' : 'Nieuwe teamnaam'), input, h('button', { class: 'primary' }, 'Meedoen')),
    view.solo && view.lobby && h('p', { class: 'hint' }, 'Je krijgt je eigen tijdlijn.'),
    view.free.length > 0 && [h('h3', {}, view.solo ? 'Was je al bezig? Kies je naam' : 'Of sluit je aan bij een team'),
      h('div', { class: 'row' }, view.free.map((n) => button(n, () => join(n))))]);
}

// Raden mag iedereen, tot de onthulling. Wordt vanzelf verstuurd.
function sendGuess() {
  clearTimeout(typing);
  send('guess', { guess });
}
function guessFields() {
  const field = (key, label) => h('div', {}, h('label', { for: key }, label),
    h('input', { id: key, type: 'text', maxlength: 100, autocomplete: 'off', value: guess[key],
      oninput: (e) => { guess[key] = e.target.value; clearTimeout(typing); typing = setTimeout(sendGuess, 300); }, onchange: sendGuess }));
  return [h('div', { class: 'cols' }, field('title', 'Titel raden'), field('artist', 'Artiest raden')),
    h('p', { class: 'hint' }, 'Allebei goed is 1 joker erbij. Je kunt typen tot de onthulling.')];
}

function turnScreen(me) {
  const team = view.teams[view.turn];
  const myTurn = view.you === view.turn;
  const canSteal = view.phase === 'steal' && !myTurn && !view.steal && me.jokers > 0 && !view.busy;
  const play = button(view.playing ? 'Pauze' : 'Speel af', () => send('play'), { disabled: view.busy });
  const mark = (slot, i) => ({ slot, name: view.teams[i].name, team: i });
  const marks = [];
  let piece = null;
  if (view.phase === 'listen' && myTurn) piece = mark(view.slot, view.turn);
  else if (view.slot !== null) marks.push(mark(view.slot, view.turn));
  if (view.steal) marks.push(mark(view.steal.slot, view.steal.team));
  else if (canSteal) piece = mark(stealSlot, view.you);
  const teamDial = dial(team.cards, {
    piece, marks,
    canPick: (i) => !view.busy && (myTurn || i !== view.slot),
    pick: (slot) => { if (myTurn) send('slot', { slot }); else { stealSlot = slot; render(); } },
  });
  const name = h('span', { class: 'team', style: tint(view.turn) }, team.name);
  const bar = (...buttons) => h('div', { class: 'bar' }, buttons);
  const lines = [h('h3', {}, myTurn ? 'Jouw tijdlijn' : `Tijdlijn van ${team.name}`), teamDial];
  const own = [!myTurn && [h('h3', {}, 'Jouw tijdlijn'), dial(me.cards)], miniLines(view.teams, [view.turn, view.you])];

  if (view.phase === 'listen') {
    return [h('div', { class: 'intro' }, timer(left),
      h('h2', {}, myTurn ? 'Jij bent aan de beurt' : [name, ' is aan de beurt']),
      h('p', {}, !myTurn ? 'Raad mee. Straks kun je kapen als je denkt dat de plek fout is.'
        : 'Luister en zet de kaart op de goede plek.')),
    myTurn && lines, h('div', { class: 'panel' }, guessFields()), !myTurn && lines,
    myTurn && h('div', { class: 'row' }, button('Ander nummer (1 joker)', () => send('skip'), { disabled: me.jokers < 1 || view.busy })),
    own, myTurn && bar(button(view.slot === null ? 'Kies eerst een plek' : `Zet vast: ${where(team.cards, view.slot)}`, () => { sendGuess(); send('lock'); }, { class: 'primary', disabled: view.slot === null || view.busy }), play)];
  }
  if (view.phase === 'steal') {
    return [h('div', { class: 'intro' }, timer(left),
      h('h2', {}, view.steal ? `${view.teams[view.steal.team].name} kaapt` : canSteal ? 'Kapen?' : 'Wil iemand kapen?'),
      h('p', {}, canSteal ? 'Denk je dat de plek fout is? Zet jouw kaart op de goede plek.'
        : view.steal ? 'Straks zie je wie er goed zat.' : myTurn ? 'Geef de anderen even de tijd.' : 'Je hebt geen jokers om te kapen.')),
    lines, h('div', { class: 'panel' }, guessFields()), own,
    canSteal && bar(button(stealSlot === null ? 'Kies een plek om te kapen' : `Kaap voor 1 joker: ${where(team.cards, stealSlot)}`, () => send('steal', { slot: stealSlot }), { class: 'primary', disabled: stealSlot === null })),
    myTurn && bar(button('Onthul', () => { sendGuess(); send('reveal'); }, { class: 'primary', disabled: view.busy }))];
  }
  const t = view.track;
  const named = view.named.map((i) => view.teams[i].name);
  return [h('div', { class: 'panel', style: elapsed(revealedAt) }, tuner(t.year),
    h('div', { class: 'after' },
      h('div', { class: 'reveal' }, t.image && h('img', { src: t.image, alt: '' }),
        h('div', {}, h('p', { class: 'year' }, t.year), h('h2', {}, t.title), h('p', {}, t.artist))),
      h('p', { class: view.winner === null ? 'verdict' : 'verdict good', role: 'status' }, verdictText(view.winner, view.turn, view.teams)),
      named.length > 0 && h('p', {}, `Titel en artiest goed: ${named.join(', ')}. 1 joker erbij.`))),
  h('div', { class: 'after', style: elapsed(revealedAt) }, lines, own),
  myTurn && bar(button('Volgende beurt', () => send('next'), { class: 'primary' }), play)];
}

function render() {
  const bar = status && h('p', { class: 'warn', role: 'status' }, status);
  if (!view) return show(app, [header(), bar]);
  const me = view.teams[view.you];
  if (!me) return show(app, [header(), bar, joinScreen()]);
  const top = header(h('strong', { class: 'team', style: tint(view.you) }, me.name), view.lobby && button('Wissel', () => send('leave')));
  if (view.lobby) {
    return show(app, [top, bar, h('section', {}, h('h2', {}, 'Je doet mee'),
      h('p', {}, 'Wacht tot het spel start op het hoofdscherm.'),
      h('h3', {}, view.solo ? 'Spelers' : 'Teams'), h('ul', {}, view.teams.map((t) => h('li', {}, t.name))),
      h('form', { onsubmit: (e) => { e.preventDefault(); send('playlist', { link }); } },
        h('label', { for: 'link' }, 'Spelen met jouw playlist? Plak de link'),
        h('div', { class: 'row' }, h('input', { id: 'link', type: 'text', value: link, autocomplete: 'off', placeholder: 'https://open.spotify.com/playlist/…', oninput: (e) => { link = e.target.value; } }), h('button', {}, 'Stel voor')),
        h('p', { class: 'hint' }, 'De playlist moet openbaar zijn. De host kiest of jullie hem gebruiken.')))]);
  }
  const over = view.phase === 'over';
  show(app, [top, bar, scores(view.teams, view.target, over ? -1 : view.turn),
    over ? [winLights(view.winners), h('h2', { class: 'big' }, winText(view.winners, view.teams)), h('h3', {}, `Jouw tijdlijn, ${jokerText(me.jokers)} over`), dial(me.cards), miniLines(view.teams, [view.you])] : turnScreen(me)].flat(3));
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
      if (data.type === 'info' || data.type === 'error') return toast(data.text);
      if (data.type === 'tick') {
        left = data.left;
        document.getElementById('timer')?.replaceWith(timer(left));
        return;
      }
      if (data.type !== 'view') return;
      if (data.view.phase === 'reveal' && (view?.phase !== 'reveal' || view.key !== data.view.key)) revealedAt = Date.now();
      view = data.view;
      status = '';
      if (view.key !== turnKey) { turnKey = view.key; guess = { title: '', artist: '' }; stealSlot = null; }
      const mine = view.teams[view.you];
      if (mine) localStorage.setItem(KEY, mine.name); else localStorage.removeItem(KEY);
      render();
    },
  }).then((r) => { room = r; }, (err) => { status = err.message; render(); });
}
