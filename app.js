import * as sp from './spotify.js';
import * as rules from './game.js';
import { CLIENT_ID } from './config.js';
import { guessIsRight } from './guess.js';
import { hostRoom, newCode, cleanCode } from './net.js';
import { h, button, header, toast, show, dial, scores, verdictText, winText, tint, timer, tuner, elapsed, winLights } from './ui.js';
import qrcode from './vendor/qrcode.mjs';
import { resolveYear, saveYear } from './years.js';

const app = document.getElementById('app');
const load = (key, fallback) => JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));

const settings = { names: ['Team 1', 'Team 2'], target: 10, jokers: 2, lookup: true, timer: 0, device: 'browser', ...load('gl.settings', {}) };
let game = load('gl.game', null);
if (game) { game.guesses ??= {}; game.named ??= []; }
let playlists = null;
let playlist = null;
let devices = [];
let filter = '';
let busy = '';      // tekst zolang er iets loopt
let playing = false;
let started = false; // is het huidige nummer al gestart?
let stealing = null; // team dat een kaapplek kiest
let fixing = false;   // jaar aan het verbeteren
let revealedAt = 0;   // voor de animatie van de naald
let deadline = null;  // einde van de beurttijd
let left = null;      // resterende seconden op de klok
let room = null;     // { code, ready, net } als telefoons mee kunnen doen
let showRoom = false; // QR-code tonen tijdens het spel

/* ---------- Hulpjes ---------- */

async function run(label, task) {
  if (busy) return;
  busy = label;
  render();
  try {
    await task();
  } catch (err) {
    console.error(err);
    toast(err instanceof TypeError ? 'Geen verbinding. Controleer je internet.' : err.message);
  } finally {
    busy = '';
    render();
  }
}

const update = (key, value) => { settings[key] = value; save('gl.settings', settings); };

/* ---------- Schermen ---------- */

function loginScreen() {
  const input = h('input', { id: 'client', value: sp.getClientId(), autocomplete: 'off', spellcheck: 'false', required: true });
  const submit = (e) => {
    e.preventDefault();
    const id = input.value.trim();
    if (!/^[0-9a-f]{32}$/i.test(id)) return toast('Een Client ID bestaat uit 32 letters en cijfers.');
    run('Naar Spotify…', () => sp.login(id));
  };
  const joinCode = h('input', { id: 'code', type: 'text', maxlength: 7, autocomplete: 'off', autocapitalize: 'characters' });
  const ownApp = [
      h('ol', {},
        h('li', {}, 'Maak een app op ', h('a', { href: 'https://developer.spotify.com/dashboard', target: '_blank', rel: 'noopener' }, 'developer.spotify.com/dashboard'), ' en kies Web API en Web Playback SDK.'),
        h('li', {}, 'Vul daar als Redirect URI precies dit in:', h('code', {}, sp.redirectUri)),
        h('li', {}, 'Kopieer de Client ID hierheen. Het secret heb je niet nodig.')),
      location.hostname === 'localhost' && h('p', { class: 'warn' }, 'Spotify accepteert “localhost” niet. ',
        h('a', { href: location.href.replace('localhost', '127.0.0.1') }, 'Open het spel via 127.0.0.1')),
      h('form', { onsubmit: submit }, h('label', { for: 'client' }, 'Client ID'), input,
        h('button', { class: CLIENT_ID ? '' : 'primary' }, CLIENT_ID ? 'Inloggen met eigen app' : 'Inloggen met Spotify')),
  ];
  return [
    header(),
    h('section', { class: 'narrow' },
      h('h2', {}, 'Hoor het nummer, vind het jaar'),
      h('p', {}, 'Een muziekspel met je eigen Spotify-playlist. Je hebt Spotify Premium nodig.'),
      CLIENT_ID
        ? [button('Inloggen met Spotify', () => run('Naar Spotify…', () => sp.login(CLIENT_ID)), { class: 'primary' }),
          h('details', {}, h('summary', {}, 'Eigen Spotify-app gebruiken'), ownApp)]
        : ownApp,
      h('form', { class: 'join', onsubmit: (e) => {
        e.preventDefault();
        const code = cleanCode(joinCode.value);
        if (code.length !== 5) return toast('De code bestaat uit 5 tekens.');
        location.assign(`${sp.redirectUri}?kamer=${code}`);
      } }, h('label', { for: 'code' }, 'Meedoen met iemand anders? Vul de code in'),
      h('div', { class: 'row' }, joinCode, h('button', {}, 'Meedoen')))),
  ];
}

function pickPlaylist(p) {
  playlist = p;
  scrollTo(0, 0);
  render();
  refreshDevices();
}

function openLink(text) {
  const id = sp.parsePlaylistId(text);
  if (!id) return toast('Dit is geen link naar een Spotify-playlist.');
  run('Playlist ophalen…', async () => {
    try {
      pickPlaylist(await sp.getPlaylist(id));
    } catch (err) {
      throw err.status === 404
        ? new Error('Playlist niet gevonden. Playlists van Spotify zelf werken niet; kopieer de nummers naar een eigen playlist.')
        : err;
    }
  });
}

function playlistScreen() {
  const list = h('ul', { class: 'playlists' });
  const fill = () => list.replaceChildren(...(playlists ?? [])
    .filter((p) => p.name.toLowerCase().includes(filter.toLowerCase()))
    .map((p) => h('li', {}, h('button', { type: 'button', onclick: () => pickPlaylist(p) },
      p.image ? h('img', { src: p.image, alt: '', loading: 'lazy' }) : h('span', { class: 'noimg' }),
      h('span', {}, h('strong', {}, p.name), h('small', {}, [p.total != null && `${p.total} nummers`, p.owner].filter(Boolean).join(', ')))))));
  fill();
  const link = h('input', { id: 'link', placeholder: 'https://open.spotify.com/playlist/…' });
  return [
    header(button('Uitloggen', () => { sp.logout(); playlists = null; render(); })),
    h('section', {},
      h('h2', {}, 'Met welke playlist spelen jullie?'),
      h('div', { class: 'cols' },
        h('div', {}, h('label', { for: 'filter' }, 'Zoek in je playlists'),
          h('input', { id: 'filter', type: 'search', value: filter, oninput: (e) => { filter = e.target.value; fill(); } })),
        h('form', { onsubmit: (e) => { e.preventDefault(); openLink(link.value); } },
          h('label', { for: 'link' }, 'Of plak een link'), h('div', { class: 'row' }, link, h('button', {}, 'Open')))),
      busy ? h('p', { class: 'busy' }, busy) : null,
      playlists?.length === 0 && h('p', {}, 'Je hebt nog geen playlists. Plak hierboven een link.'),
      list),
  ];
}

async function refreshDevices() {
  try {
    devices = await sp.getDevices();
    if (settings.device !== 'browser' && !devices.some((d) => d.id === settings.device)) settings.device = 'browser';
    render();
  } catch (err) { toast(err.message); }
}

function setupScreen() {
  const number = (key, label, min, max) => h('div', {}, h('label', { for: key }, label),
    h('input', { id: key, type: 'number', min, max, value: settings[key],
      onchange: (e) => { update(key, Math.min(max, Math.max(min, parseInt(e.target.value, 10) || min))); e.target.value = settings[key]; } }));
  return [
    header(button('Andere playlist', () => { playlist = null; render(); })),
    h('section', { class: 'narrow' },
      h('h2', {}, playlist.name),
      h('fieldset', { disabled: Boolean(busy) },
        h('legend', {}, 'Teams of spelers'),
        settings.names.map((name, i) => h('div', { class: 'row' },
          h('input', { id: `team-${i}`, type: 'text', value: name, maxlength: 24, 'aria-label': `Naam ${i + 1}`,
            oninput: (e) => { settings.names[i] = e.target.value; broadcast(); },
            onchange: (e) => { fixNames(); e.target.value = settings.names[i]; broadcast(); } }),
          players(i) > 0 && h('small', {}, players(i) === 1 ? '1 telefoon' : `${players(i)} telefoons`),
          settings.names.length > 1 && button('Weg', () => removeTeam(i), { 'aria-label': `Verwijder ${name}` }))),
        settings.names.length < 8 && button('Team toevoegen', () => { settings.names.push(`Team ${settings.names.length + 1}`); fixNames(); render(); })),
      roomPanel(),
      h('div', { class: 'cols' }, number('target', 'Kaarten om te winnen', 3, 20), number('jokers', 'Jokers bij de start', 0, rules.MAX_JOKERS),
        h('div', {}, h('label', { for: 'limit' }, 'Tijd per beurt'),
          h('select', { id: 'limit', onchange: (e) => update('timer', Number(e.target.value)) },
            [0, 30, 45, 60].map((s) => h('option', { value: s, selected: settings.timer === s }, s ? `${s} seconden` : 'Geen limiet'))))),
      h('label', { for: 'device' }, 'Muziek afspelen op'),
      h('div', { class: 'row' },
        h('select', { id: 'device', onchange: (e) => { update('device', e.target.value); render(); } },
          h('option', { value: 'browser', selected: settings.device === 'browser' }, 'Deze browser'),
          devices.map((d) => h('option', { value: d.id, selected: settings.device === d.id }, d.name))),
        button('Vernieuwen', refreshDevices)),
      h('p', { class: 'hint' }, settings.device === 'browser'
        ? 'Staat je speaker er niet bij? Open daar Spotify en kies Vernieuwen.'
        : 'Let op: de Spotify-app op dat apparaat toont titel en artiest. Leg het scherm uit het zicht.'),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: settings.lookup, onchange: (e) => update('lookup', e.target.checked) }),
        h('span', {}, 'Zoek het originele jaar op bij MusicBrainz. Dat voorkomt verkeerde jaren bij remasters en verzamelalbums. Titel en artiest worden daarvoor naar MusicBrainz gestuurd.')),
      button(busy || 'Start het spel', startGame, { class: 'primary', disabled: Boolean(busy) })),
  ];
}

/* ---------- Meespelen met telefoons ---------- */

const players = (team) => (room?.net ? [...room.net.conns].filter((c) => c.team === team).length : 0);

// Lege en dubbele namen voorkomen; telefoons vinden hun team na verversen terug op naam.
function fixNames() {
  const seen = new Set();
  settings.names = settings.names.map((raw, i) => {
    const base = raw.trim() || `Team ${i + 1}`;
    let name = base;
    for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    seen.add(name.toLowerCase());
    return name;
  });
  save('gl.settings', settings);
}

function removeTeam(i) {
  settings.names.splice(i, 1);
  for (const c of room?.net?.conns ?? []) {
    if (c.team === i) c.team = null;
    else if (c.team > i) c.team--;
  }
  save('gl.settings', settings);
  render();
}

function openRoom(code = newCode()) {
  const mine = room = { code, ready: false, net: null };
  save('gl.room', code);
  render();
  hostRoom(code, {
    ready() { mine.ready = true; render(); },
    message: onPhone,
    leave() { render(); },
    error: toast,
  }).then((net) => {
    if (room === mine) mine.net = net; else net.close();
  }, (err) => { closeRoom(); toast(err.message); });
}

function closeRoom() {
  room?.net?.close();
  room = null;
  showRoom = false;
  localStorage.removeItem('gl.room');
  render();
}

function roomPanel() {
  if (!room) {
    return h('div', { class: 'room' }, h('h3', {}, 'Meespelen op eigen telefoon'),
      h('p', {}, 'Spelers scannen een code en doen mee vanaf hun eigen scherm. Zij hebben geen Spotify nodig.'),
      button('Laat spelers meedoen', () => openRoom()));
  }
  const url = `${sp.redirectUri}?kamer=${room.code}`;
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  return h('div', { class: 'room' }, h('h3', {}, 'Scan om mee te doen'),
    h('div', { class: 'row' },
      h('img', { class: 'qr', src: qr.createDataURL(6, 24), alt: `QR-code voor kamer ${room.code}` }),
      h('div', {}, h('p', { class: 'code' }, room.code),
        h('p', { class: 'hint' }, room.ready ? 'Of open het spel en vul deze code in. Houd dit scherm open tijdens het spelen.' : 'Kamer openen…'),
        h('div', { class: 'row' },
          button('Kopieer link', () => navigator.clipboard.writeText(url).then(() => toast('Link gekopieerd.'), () => toast(url))),
          button('Sluit kamer', closeRoom)))));
}

// Wat telefoons te zien krijgen. Het huidige nummer gaat pas mee na de onthulling.
function viewFor(team) {
  const view = { you: team, lobby: !game, busy: Boolean(busy), playing };
  if (!game) return { ...view, key: 'lobby', teams: settings.names.map((name) => ({ name })) };
  const shown = game.phase === 'reveal';
  const t = game.current;
  return {
    ...view,
    key: `${game.turn}-${game.deck.length}`,
    target: game.target, turn: game.turn, phase: game.phase, slot: game.slot, steal: game.steal, winners: game.winners,
    teams: game.teams.map(({ name, jokers, cards }) => ({ name, jokers, cards: cards.map(({ year, title, artist }) => ({ year, title, artist })) })),
    track: shown ? { year: t.year, title: t.title, artist: t.artist, image: t.image } : null,
    winner: shown ? rules.cardWinner(game) : null,
    named: shown ? game.named : [],
  };
}

function broadcast() {
  for (const conn of room?.net?.conns ?? []) {
    const view = viewFor(conn.team ?? null);
    const text = JSON.stringify(view);
    if (conn.last === text || !conn.open) continue;
    conn.last = text;
    conn.send({ type: 'view', view });
  }
}

function joinTeam(conn, rawName, back) {
  const name = String(rawName ?? '').trim().slice(0, 24);
  const names = game ? game.teams.map((t) => t.name) : settings.names;
  let i = names.findIndex((n) => n.toLowerCase() === name.toLowerCase());
  if (i < 0 && !game && name && !busy) {
    // Eerst een ongebruikte "Team 1"-plek vullen, anders een team erbij.
    i = names.findIndex((n, k) => /^Team \d+$/.test(n) && !players(k));
    if (i < 0 && names.length < 8) i = names.length;
    if (i >= 0) { names[i] = name; fixNames(); }
  }
  if (i < 0) {
    if (!back) conn.send({ type: 'error', text: game ? 'Het spel is al bezig. Sluit je aan bij een team.' : 'Er is nu geen plek. Sluit je aan bij een team.' });
    return;
  }
  conn.team = i;
}

// Telefoons mogen alleen wat hun team op dat moment mag.
function onPhone(conn, msg) {
  if (msg.type === 'guess') return takeGuess(conn.team, msg.guess);
  if (msg.type === 'join') joinTeam(conn, msg.name, msg.back);
  else if (msg.type === 'leave' && !game) conn.team = null;
  else if (game && conn.team != null && !busy) {
    const myTurn = conn.team === game.turn;
    const size = game.teams[game.turn].cards.length;
    const slotOk = Number.isInteger(msg.slot) && msg.slot >= 0 && msg.slot <= size;
    const { phase } = game;
    if (msg.type === 'steal') {
      if (phase === 'steal' && !game.steal && slotOk && msg.slot !== game.slot && rules.canSteal(game, conn.team)) {
        stealing = conn.team;
        chooseSlot(msg.slot);
      }
    } else if (myTurn) {
      if (msg.type === 'slot' && phase === 'listen' && slotOk) chooseSlot(msg.slot);
      else if (msg.type === 'lock' && phase === 'listen' && game.slot !== null) lock();
      else if (msg.type === 'skip' && phase === 'listen' && game.teams[game.turn].jokers > 0) { rules.skip(game); newTurn(); }
      else if (msg.type === 'reveal' && phase === 'steal') reveal();
      else if (msg.type === 'next' && phase === 'reveal') next();
      else if (msg.type === 'play' && phase !== 'over') togglePlay(false);
    }
  }
  render();
}

function startGame() {
  fixNames();
  // Meteen in de klik verbinden, zodat de speler klaar is bij de eerste beurt.
  sp.warmUp(settings.device).catch((err) => toast(err.message));
  run('Nummers ophalen…', async () => {
    let tracks;
    try {
      tracks = await sp.getTracks(playlist.id);
    } catch (err) {
      throw err.status === 403 || err.status === 404
        ? new Error('Spotify geeft de nummers van deze playlist niet vrij. Kopieer ze naar een eigen playlist.')
        : err;
    }
    const fresh = rules.createGame({ names: settings.names, target: settings.target, jokers: settings.jokers, deck: rules.shuffle(tracks) });
    busy = 'Beginjaren opzoeken…';
    render();
    for (const team of fresh.teams) team.cards[0].year = await resolveYear(team.cards[0], settings.lookup);
    game = fresh;
    newTurn();
  });
}

// Iedereen mag raden tot de onthulling. Wordt tijdens het typen verstuurd.
function takeGuess(team, guess) {
  if (!game || team == null || !['listen', 'steal'].includes(game.phase)) return;
  const text = (v) => String(v ?? '').slice(0, 100);
  game.guesses[team] = { title: text(guess?.title), artist: text(guess?.artist) };
  save('gl.game', game);
}

/* ---------- Spel ---------- */

function setClock(seconds) {
  deadline = seconds ? Date.now() + seconds * 1000 : null;
  tick();
}

function tick() {
  const now = deadline === null ? null : Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  if (now !== left) {
    left = now;
    document.getElementById('timer')?.replaceWith(timer(left));
    for (const c of room?.net?.conns ?? []) if (c.open) c.send({ type: 'tick', left });
  }
  if (now === 0 && !busy) {
    deadline = null;
    if (game?.phase === 'listen') lock();
    else if (game?.phase === 'steal') reveal();
  }
}
setInterval(tick, 250);

// Het hoofdscherm mag niet uitvallen: dan stopt de muziek en raken telefoons los.
function keepAwake() {
  if (!document.hidden) navigator.wakeLock?.request('screen').catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (game) keepAwake(); });

function newTurn() {
  if (started && playing) sp.pause().catch(() => {});
  playing = started = fixing = false;
  setClock(0);
  stealing = null;
  save('gl.game', game);
  // Alvast opzoeken, zodat onthullen niet hoeft te wachten.
  if (game.current) [game.current, ...game.deck.slice(0, 2)].forEach((t) => resolveYear(t, settings.lookup));
  scrollTo(0, 0);
  render();
}

async function togglePlay(restart) {
  if (busy) return;
  const track = game.current;
  try {
    if (playing && !restart) {
      await sp.pause();
      playing = false;
    } else {
      await sp.play(settings.device, started && !restart ? undefined : track.uri);
      if (track !== game?.current) return;
      if (!started && game.phase === 'listen') setClock(settings.timer);
      playing = started = true;
      keepAwake();
    }
  } catch (err) { toast(err.message); }
  render();
}

function chooseSlot(i) {
  if (stealing !== null) {
    game.steal = { team: stealing, slot: i };
    stealing = null;
  } else game.slot = i;
  save('gl.game', game);
  render();
}

function lock() {
  game.phase = 'steal';
  setClock(settings.timer && 15);
  if (!game.teams.some((_, i) => rules.canSteal(game, i))) return reveal();
  save('gl.game', game);
  render();
}

function next() {
  rules.endTurn(game);
  newTurn();
}

const reveal = () => run('Jaar opzoeken…', async () => {
  setClock(0);
  game.current.year = await resolveYear(game.current, settings.lookup);
  game.phase = 'reveal';
  game.named = game.teams.flatMap((_, i) => (guessIsRight(game.guesses[i], game.current) ? [i] : []));
  revealedAt = Date.now();
  stealing = null;
  save('gl.game', game);
});

function quit() {
  if (game.phase !== 'over' && !confirm('Dit spel stoppen?')) return;
  if (playing) sp.pause().catch(() => {});
  playing = started = false;
  setClock(0);
  update('names', game.teams.map((t) => t.name));
  game = null;
  localStorage.removeItem('gl.game');
  render();
}

function teamDial(team) {
  const picking = (game.phase === 'listen' || stealing !== null) && !busy;
  return dial(team.cards, {
    mine: game.slot, mineName: team.name, mineTeam: game.teams.indexOf(team),
    steal: game.steal?.slot, stealName: game.steal && game.teams[game.steal.team].name, stealTeam: game.steal?.team,
    canPick: (i) => picking && !(stealing !== null && i === game.slot),
    pick: chooseSlot,
  });
}

const playButton = (props = {}) => button(playing ? 'Pauze' : 'Speel af', () => togglePlay(false), { disabled: Boolean(busy), ...props });
const bigPlay = () => playButton({ class: playing ? 'play on' : 'play' });

const listenScreen = (team) => [
  h('div', { class: 'panel tune' }, bigPlay(),
    h('div', {}, timer(left),
      h('h2', {}, h('span', { class: 'team', style: tint(game.turn) }, team.name), ', waar hoort dit nummer?'),
      h('p', {}, game.slot === null ? 'Luister en kies een plek op je tijdlijn.' : 'Plek gekozen. Je kunt nog wisselen.'),
      started && button('Vanaf het begin', () => togglePlay(true), { class: 'quiet' }))),
  h('h3', {}, `Tijdlijn van ${team.name}`),
  teamDial(team),
  h('div', { class: 'row' },
    button('Ander nummer (1 joker)', () => { rules.skip(game); newTurn(); }, { disabled: team.jokers < 1 || Boolean(busy) }),
    button('Speelt niet af? Vervang gratis', () => { rules.replaceTrack(game); newTurn(); }, { class: 'quiet', disabled: Boolean(busy) })),
  h('div', { class: 'bar' }, button('Zet vast', lock, { class: 'primary', disabled: game.slot === null || Boolean(busy) })),
];

function stealScreen(team) {
  const thief = game.steal && game.teams[game.steal.team];
  return [
    h('div', { class: 'panel tune' }, bigPlay(),
      h('div', {}, timer(left),
        h('h2', {}, stealing !== null ? `${game.teams[stealing].name}, kies een andere plek` : thief ? `${thief.name} kaapt mee` : 'Wil iemand kapen?'),
        h('p', {}, `${game.slot === null ? `${team.name} koos geen plek. ` : ''}Kapen kost 1 joker. Zat ${team.name} fout en jij goed, dan is de kaart van jou.`),
        !game.steal && h('div', { class: 'row' }, game.teams.map((t, i) => rules.canSteal(game, i) &&
          button(`${t.name} kaapt`, () => { stealing = stealing === i ? null : i; render(); }, { 'aria-pressed': String(stealing === i), disabled: Boolean(busy) }))))),
    h('h3', {}, `Tijdlijn van ${team.name}`),
    teamDial(team),
    h('div', { class: 'bar' }, button(busy || 'Onthul', reveal, { class: 'primary', disabled: Boolean(busy) })),
  ];
}

function yearFix(track) {
  if (!fixing) return button('Klopt dit jaar niet?', () => { fixing = true; render(); document.getElementById('year').focus(); }, { class: 'quiet' });
  const input = h('input', { id: 'year', type: 'number', inputmode: 'numeric', value: track.year });
  const submit = (e) => {
    e.preventDefault();
    const year = parseInt(input.value, 10);
    if (!(year >= 1900 && year <= new Date().getFullYear() + 1)) return toast('Vul een jaartal in, bijvoorbeeld 1998.');
    track.year = year;
    saveYear(track.id, year);
    save('gl.game', game);
    fixing = false;
    render();
  };
  return h('form', { onsubmit: submit }, h('label', { for: 'year' }, 'Juiste jaar'),
    h('div', { class: 'row' }, input, h('button', {}, 'Bewaar'), button('Annuleer', () => { fixing = false; render(); }, { class: 'quiet' })),
    h('p', { class: 'hint' }, 'Het spel rekent de beurt opnieuw uit en onthoudt dit jaar.'));
}

function revealScreen(team) {
  const t = game.current;
  const winner = rules.cardWinner(game);
  const toggle = (i) => {
    game.named = game.named.includes(i) ? game.named.filter((n) => n !== i) : [...game.named, i];
    save('gl.game', game);
    render();
  };
  const guesses = game.teams.flatMap(({ name }, i) => {
    const g = game.guesses[i];
    return g?.title || g?.artist ? [h('li', {}, `${name}: ${g.title || '?'} van ${g.artist || '?'}`)] : [];
  });
  return [
    h('div', { class: 'panel', style: elapsed(revealedAt) }, tuner(t.year),
      h('div', { class: 'after' },
        h('div', { class: 'reveal' },
          t.image && h('img', { src: t.image, alt: '' }),
          h('div', {}, h('p', { class: 'year' }, t.year), h('h2', {}, t.title), h('p', {}, t.artist))),
        h('p', { class: winner === null ? 'verdict' : 'verdict good', role: 'status' }, verdictText(winner, game.turn, game.teams)),
        h('h3', {}, 'Wie wist titel en artiest? Goed is 1 joker erbij'),
        guesses.length > 0 && h('ul', {}, guesses),
        h('div', { class: 'row' }, game.teams.map(({ name }, i) => button(name, () => toggle(i), { 'aria-pressed': String(game.named.includes(i)) }))),
        yearFix(t))),
    h('div', { class: 'after', style: elapsed(revealedAt) }, h('h3', {}, `Tijdlijn van ${team.name}`), teamDial(team)),
    h('div', { class: 'bar' }, button('Volgende beurt', next, { class: 'primary' }), playButton()),
  ];
}

function gameScreen() {
  if (game.phase === 'over') {
    return [header(), winLights(game.winners), h('h2', { class: 'big' }, winText(game.winners, game.teams)),
      !game.current && h('p', {}, 'Alle nummers uit de playlist zijn op.'),
      scores(game.teams, game.target, -1),
      game.winners.map((i) => teamDial(game.teams[i])),
      h('div', { class: 'bar' }, button('Nieuw spel', quit, { class: 'primary' }))];
  }
  const screen = { listen: listenScreen, steal: stealScreen, reveal: revealScreen }[game.phase];
  return [
    header(button('Telefoons', () => { showRoom = !showRoom; if (showRoom && !room) openRoom(); render(); }, { 'aria-pressed': String(showRoom) }), button('Stop', quit)),
    showRoom && roomPanel(),
    scores(game.teams, game.target, game.turn),
    screen(game.teams[game.turn]),
  ];
}

function render() {
  if (!game && sp.loggedIn() && !playlists && !busy) {
    playlists = [];
    run('Playlists ophalen…', async () => {
      try {
        playlists = await sp.getPlaylists();
      } catch (err) {
        throw err.status === 403 ? new Error('Geen toegang. Staat dit account bij User Management van je Spotify-app, en heeft de eigenaar Premium?') : err;
      }
    });
    return;
  }
  const screen = !sp.loggedIn() ? loginScreen() : game ? gameScreen() : playlist ? setupScreen() : playlistScreen();
  show(app, screen);
  broadcast();
}

try {
  await sp.handleRedirect();
} catch (err) { toast(err.message); }
render();
if (sp.loggedIn() && load('gl.room', null)) openRoom(load('gl.room', null));
