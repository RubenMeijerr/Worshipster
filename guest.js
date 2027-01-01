// Scherm van een medespeler. Kent alleen wat het hoofdscherm stuurt; geen Spotify-login nodig.
import { joinRoom, cleanCode } from './net.js';
import { h, button, header, toast, show, dial, where, miniLines, scores, verdictText, jokerText, timer, elapsed, fly, cover, winScreen, winText } from './ui.js';
import { worldWorks, drawWorld, revealTime, peekScene, peekBottom, playersBar, soundButton, slotButtons, trackCard, cardSheet, cardButtons } from './world.js';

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
let peek = null;      // bij wie kijken we even?
let guessing = false; // staat het raadvenster open?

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

// Alleen voor wie aan de beurt is, tot de plek vastligt. Wordt vanzelf verstuurd.
function sendGuess() {
  clearTimeout(typing);
  send('guess', { guess });
}
function guessFields() {
  const field = (key, label) => h('div', {}, h('label', { for: key }, label),
    h('input', { id: key, type: 'text', maxlength: 100, autocomplete: 'off', value: guess[key],
      oninput: (e) => { guess[key] = e.target.value; clearTimeout(typing); typing = setTimeout(sendGuess, 300); }, onchange: sendGuess }));
  return [h('div', { class: 'cols' }, field('title', 'Titel raden'), field('artist', 'Artiest raden')),
    h('p', { class: 'hint' }, 'Raden hoeft niet. Allebei goed is 1 joker erbij.')];
}

function turnScreen(me) {
  const team = view.teams[view.turn];
  const myTurn = view.you === view.turn;
  const canSteal = view.phase === 'steal' && !myTurn && !view.steal && me.jokers > 0 && !view.busy;
  const play = button(view.playing ? 'Pauze' : 'Speel af', () => send('play'), { disabled: view.busy });
  const mark = (slot, i) => ({ slot, name: view.teams[i].name, thief: i !== view.turn, key: view.key });
  const marks = [];
  let piece = null;
  if (view.phase === 'listen' && myTurn) piece = mark(view.slot, view.turn);
  else if (view.slot !== null) marks.push(mark(view.slot, view.turn));
  if (view.steal) marks.push(mark(view.steal.slot, view.steal.team));
  else if (canSteal) piece = mark(stealSlot, view.you);
  const teamDial = dial(team.cards, {
    piece, marks, fresh: view.track && { card: view.track, won: view.winner !== null },
    canPick: (i) => !view.busy && (myTurn || i !== view.slot),
    pick: (slot) => { if (myTurn) send('slot', { slot }); else { stealSlot = slot; render(); } },
  });
  const bar = (...buttons) => h('div', { class: 'bar' }, buttons);
  const lines = [h('h3', {}, myTurn ? 'Jouw tijdlijn' : `Tijdlijn van ${team.name}`), teamDial];
  const own = [!myTurn && [h('h3', {}, 'Jouw tijdlijn'), dial(me.cards)], miniLines(view.teams, [view.turn, view.you])];

  if (view.phase === 'listen') {
    return [h('div', { class: 'intro' }, timer(left),
      h('h2', {}, myTurn ? 'Jij bent aan de beurt' : `${team.name} is aan de beurt`),
      h('p', {}, !myTurn ? 'Luister mee. Straks kun je kapen als je denkt dat de plek fout is.'
        : 'Luister en zet de kaart op de goede plek.')),
    lines, myTurn && h('div', { class: 'guess' }, guessFields()),
    myTurn && h('div', { class: 'row' }, button('Ander nummer (1 joker)', () => send('skip'), { disabled: me.jokers < 1 || view.busy })),
    own, myTurn && bar(button(view.slot === null ? 'Kies eerst een plek' : `Zet vast: ${where(team.cards, view.slot)}`, () => { sendGuess(); send('lock'); }, { class: 'primary', disabled: view.slot === null || view.busy }), play)];
  }
  if (view.phase === 'steal') {
    return [h('div', { class: 'intro' }, timer(left),
      h('h2', {}, view.steal ? `${view.teams[view.steal.team].name} kaapt` : canSteal ? 'Kapen?' : 'Wil iemand kapen?'),
      h('p', {}, canSteal ? 'Denk je dat de plek fout is? Zet jouw kaart op de goede plek.'
        : view.steal ? 'Straks zie je wie er goed zat.' : myTurn ? 'Geef de anderen even de tijd.' : 'Je hebt geen jokers om te kapen.')),
    lines, own,
    canSteal && bar(button(stealSlot === null ? 'Kies een plek om te kapen' : `Kaap voor 1 joker: ${where(team.cards, stealSlot)}`, () => send('steal', { slot: stealSlot }), { class: 'primary', disabled: stealSlot === null })),
    myTurn && bar(button('Onthul', () => send('reveal'), { class: 'primary', disabled: view.busy }))];
  }
  const t = view.track;
  return [lines, h('div', { class: 'answer', style: elapsed(revealedAt) },
    h('div', { class: 'after' },
      h('div', { class: 'reveal' }, t.image && cover(t.image),
        h('div', {}, h('p', { class: 'year' }, t.year), h('h2', {}, t.title), h('p', {}, t.artist))),
      h('p', { class: view.winner === null ? 'verdict' : 'verdict good', role: 'status' }, verdictText(view.winner, view.turn, view.teams)),
      view.named && h('p', {}, `${team.name} wist titel en artiest: 1 joker erbij.`))),
  own,
  myTurn && bar(button('Volgende beurt', () => send('next'), { class: 'primary' }), play)];
}

/* ---------- In de speelwereld ---------- */

const named = (track) => ({ ...track, id: `${track.year}-${track.title}-${track.artist}` });
const stealable = (me) => view.phase === 'steal' && view.you !== view.turn && !view.steal && me.jokers > 0 && !view.busy;
const setPeek = (i) => { peek = i; render(); };

function sceneFor(me) {
  if (peek !== null) return peekScene({ ...view.teams[peek], cards: view.teams[peek].cards.map(named) });
  const myTurn = view.you === view.turn;
  const team = view.teams[view.turn];
  const mark = (slot, i) => ({ slot, name: view.teams[i].name, thief: i !== view.turn });
  const marks = [];
  let piece = null;
  if (view.phase === 'listen' && myTurn) piece = mark(view.slot, view.turn);
  else if (view.slot !== null) marks.push(mark(view.slot, view.turn));
  if (view.steal) marks.push(mark(view.steal.slot, view.steal.team));
  else if (stealable(me)) piece = mark(stealSlot, view.you);
  return {
    key: view.key, team: team.name, cards: team.cards.map(named), piece, marks, playing: view.playing,
    reveal: view.phase === 'reveal' && { card: named(view.track), since: revealedAt, outcome: view.winner === null ? 'lost' : 'won', thief: view.winner !== null && view.winner !== view.turn ? view.teams[view.winner].name : null },
    over: view.phase === 'over' && view.winners.flatMap((i) => view.teams[i].cards.map(named)),
    canPick: (i) => !view.busy && (myTurn || i !== view.slot),
    pick: (slot) => { if (myTurn) { view.slot = slot; send('slot', { slot }); } else stealSlot = slot; render(); },
  };
}

function hudBottom(me) {
  const team = view.teams[view.turn];
  const myTurn = view.you === view.turn;
  const back = () => setPeek(null);
  if (peek !== null) return peekBottom(view.teams[peek], peek === view.you, back);
  const play = button(view.playing ? 'Pauze' : 'Speel af', () => send('play'), { class: 'play', disabled: view.busy });
  const acts = (...buttons) => h('div', { class: 'acts' }, buttons);
  if (view.phase === 'over') return [h('h2', {}, winText(view.winners, view.teams))];
  if (view.phase === 'listen' && !myTurn) {
    return [timer(left), h('h2', {}, `${team.name} is aan de beurt`), h('p', { class: 'tip' }, 'Luister mee. Straks kun je kapen als je denkt dat de plek fout is.')];
  }
  if (view.phase === 'listen') {
    const guessed = guess.title || guess.artist;
    return [timer(left), h('h2', {}, view.slot === null ? 'Jij bent aan de beurt' : `${where(team.cards, view.slot)}?`),
      button(guessed ? `Jouw gok: ${guess.title || '?'} van ${guess.artist || '?'}` : 'Raad titel en artiest (+1 joker)', () => { guessing = true; render(); document.getElementById('title').focus(); }, { class: 'guessing', 'aria-pressed': String(Boolean(guessed)) }),
      acts(play, button(view.slot === null ? 'Kies een plek' : 'Zet vast', () => { sendGuess(); send('lock'); }, { class: 'primary', disabled: view.slot === null || view.busy })),
      h('div', { class: 'minor' }, button('Ander nummer (1 joker)', () => send('skip'), { disabled: me.jokers < 1 || view.busy }))];
  }
  if (view.phase === 'steal') {
    const can = stealable(me);
    return [timer(left), h('h2', {}, view.steal ? `${view.teams[view.steal.team].name} kaapt mee!` : can ? 'Durf jij te kapen?' : 'Wie durft te kapen?'),
      h('p', { class: 'tip' }, can ? 'Denk je dat de plek fout is? Hang jouw lampion op de goede plek.'
        : view.steal ? 'Straks zie je wie er goed zat.' : myTurn ? 'Geef de anderen even de tijd.' : 'Je hebt geen jokers om te kapen.'),
      can && acts(button(stealSlot === null ? 'Kies een plek' : 'Kaap voor 1 joker', () => send('steal', { slot: stealSlot }), { class: 'primary', disabled: stealSlot === null })),
      myTurn && acts(play, button('Onthul', () => send('reveal'), { class: 'primary', disabled: view.busy }))];
  }
  return h('div', { class: 'after answer', style: `${elapsed(revealedAt)};--wait:${revealTime()}s` },
    h('p', { class: view.winner === null ? 'verdict' : 'verdict good', role: 'status' }, verdictText(view.winner, view.turn, view.teams)),
    trackCard(view.track, view.named && h('small', {}, `${team.name} wist titel en artiest: 1 joker erbij`)),
    myTurn && acts(play, button('Volgende beurt', () => send('next'), { class: 'primary' })));
}

function hud(me, scene, bar) {
  const mayGuess = view.phase === 'listen' && view.you === view.turn && peek === null;
  const close = (e) => { e.preventDefault(); sendGuess(); guessing = false; render(); };
  return [h('div', { class: 'hud-top' }, bar,
    playersBar(view.teams, { target: view.target, active: view.phase === 'over' ? -1 : view.turn, you: view.you, peek, onPeek: setPeek }),
    h('div', { class: 'tools' }, soundButton(render))),
  guessing && mayGuess ? h('form', { class: 'sheet', onsubmit: close }, guessFields(), h('button', { class: 'primary' }, 'Klaar')) : cardSheet(scene, render),
  slotButtons(scene), view.phase !== 'over' && cardButtons(scene, render), h('div', { class: `hud-bottom ${peek === null ? view.phase : 'peek'}` }, hudBottom(me))];
}

function render() {
  draw();
  const me = view?.teams[view.you];
  drawWorld(app, me && !view.lobby && worldWorks() ? sceneFor(me) : null, render);
}

function draw() {
  const bar = status && h('p', { class: 'warn', role: 'status' }, status);
  if (!view) return show(app, [header(), bar]);
  const me = view.teams[view.you];
  if (!me) return show(app, [header(), bar, joinScreen()]);
  const top = header(h('strong', {}, me.name), view.lobby && button('Wissel', () => send('leave')));
  if (view.lobby) {
    return show(app, [top, bar, h('section', {}, h('h2', {}, 'Je doet mee'),
      h('p', {}, 'Wacht tot het spel start op het hoofdscherm.'),
      h('h3', {}, view.solo ? 'Spelers' : 'Teams'), h('ul', {}, view.teams.map((t) => h('li', {}, t.name))),
      h('form', { onsubmit: (e) => { e.preventDefault(); send('playlist', { link }); } },
        h('label', { for: 'link' }, 'Spelen met jouw playlist? Plak de link'),
        h('div', { class: 'row' }, h('input', { id: 'link', type: 'text', value: link, autocomplete: 'off', placeholder: 'https://open.spotify.com/playlist/…', oninput: (e) => { link = e.target.value; } }), h('button', {}, 'Stel voor')),
        h('p', { class: 'hint' }, 'De playlist moet openbaar zijn. De host kiest of jullie hem gebruiken.')))]);
  }
  if (worldWorks()) return show(app, hud(me, sceneFor(me), bar));
  const over = view.phase === 'over';
  show(app, [top, bar, scores(view.teams, view.target, over ? -1 : view.turn),
    over ? [winScreen(view.winners, view.teams, view.target), h('h3', {}, `Jouw tijdlijn, ${jokerText(me.jokers)} over`), dial(me.cards), miniLines(view.teams, [view.you])] : turnScreen(me)].flat(3));
  fly(app, view.phase === 'reveal' ? revealedAt : 0);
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
      if (data.view.phase === 'reveal' && (view?.phase !== 'reveal' || view.key !== data.view.key)) { revealedAt = Date.now(); scrollTo(0, 0); }
      if (view?.key !== data.view.key || view?.phase !== data.view.phase) { peek = null; guessing = false; }
      view = data.view;
      status = '';
      if (view.key !== turnKey) { turnKey = view.key; guess = { title: '', artist: '' }; stealSlot = null; }
      const mine = view.teams[view.you];
      if (mine) localStorage.setItem(KEY, mine.name); else localStorage.removeItem(KEY);
      render();
    },
  }).then((r) => { room = r; }, (err) => { status = err.message; render(); });
}
