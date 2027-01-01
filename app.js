import * as sp from './spotify.js';
import * as rules from './game.js';
import * as sound from './sound.js';
import { guessIsRight } from './guess.js';
import { hostRoom, newCode, cleanCode } from './net.js';
import { h, button, header, toast, show, dial, where, miniLines, scores, verdictText, timer, elapsed, fly, cover, roseButton, winScreen, winText } from './ui.js';
import qrcode from './vendor/qrcode.mjs';
import { resolveYear, saveYear } from './years.js';

const app = document.getElementById('app');
const load = (key, fallback) => JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));

const settings = { solo: true, names: ['Speler 1', 'Speler 2'], target: 10, jokers: 2, timer: 0, device: 'browser', ...load('gl.settings', {}) };
let game = load('gl.game', null);
if (game) game.named = game.named === true; // spel uit een oudere versie
const PLACEHOLDER = /^(Team|Speler) (\d+)$/;
const MAX_TEAMS = 12;
const kind = () => (settings.solo ? 'Speler' : 'Team');
const renamePlaceholders = () => { settings.names = settings.names.map((n) => n.replace(PLACEHOLDER, `${kind()} $2`)); };
renamePlaceholders();

// Uitnodiging om te hosten: de link bevat de (niet geheime) Client ID, zodat je alleen hoeft in te loggen.
const invite = new URLSearchParams(location.search).get('app');
if (/^[0-9a-f]{32}$/i.test(invite ?? '')) {
  if (invite !== sp.getClientId()) { sp.logout(); localStorage.setItem('gl.client', invite); }
  history.replaceState(null, '', sp.redirectUri);
}

let suggestion = null; // playlist die een speler voorstelt { playlist, by }
let playlists = null;
let playlist = null;
let devices = [];
let filter = '';
let busy = '';      // tekst zolang er iets loopt
let playing = false;
let started = false; // is het huidige nummer al gestart?
let stealing = null; // team dat een kaapplek kiest
let fixing = false;   // jaar aan het verbeteren
let revealedAt = 0;   // start van de onthulling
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
  const known = sp.getClientId();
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
        h('button', { class: known ? '' : 'primary' }, known ? 'Inloggen met eigen app' : 'Inloggen met Spotify')),
  ];
  return [
    header(),
    h('section', { class: 'narrow' },
      h('h2', {}, 'Hoor het nummer, vind het jaar'),
      h('p', {}, 'Een muziekspel met je eigen Spotify-playlist. Je hebt Spotify Premium nodig.'),
      known
        ? [button('Inloggen met Spotify', () => run('Naar Spotify…', () => sp.login(known)), { class: 'primary' }),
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
      cover(p.image),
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
      hostInvite(),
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
      suggestion && h('div', { class: 'warn plain' }, h('p', {}, `${suggestion.by} stelt “${suggestion.playlist.name}” voor${suggestion.playlist.total ? ` (${suggestion.playlist.total} nummers)` : ''}.`),
        h('div', { class: 'row' }, button('Gebruik deze', () => { playlist = suggestion.playlist; suggestion = null; render(); }, { class: 'primary' }), button('Nee', () => { suggestion = null; render(); }))),
      h('div', { class: 'row modes', role: 'group', 'aria-label': 'Speelwijze' },
        [[true, 'Ieder voor zich'], [false, 'In teams']].map(([solo, label]) => button(label, () => { update('solo', solo); renamePlaceholders(); fixNames(); render(); }, { 'aria-pressed': String(settings.solo === solo), disabled: Boolean(busy) }))),
      h('p', { class: 'hint' }, settings.solo ? 'Elke speler heeft een eigen tijdlijn.' : 'Elk team deelt één tijdlijn. Meerdere telefoons kunnen bij hetzelfde team horen.'),
      h('fieldset', { disabled: Boolean(busy) },
        h('legend', {}, settings.solo ? 'Spelers' : 'Teams'),
        settings.names.map((name, i) => h('div', { class: 'row' },
          h('input', { id: `team-${i}`, type: 'text', value: name, maxlength: 24, 'aria-label': `Naam ${i + 1}`,
            oninput: (e) => { settings.names[i] = e.target.value; broadcast(); },
            onchange: (e) => { fixNames(); e.target.value = settings.names[i]; broadcast(); } }),
          players(i) > 0 && h('small', {}, players(i) === 1 ? '1 telefoon' : `${players(i)} telefoons`),
          settings.names.length > 1 && button('Weg', () => removeTeam(i), { 'aria-label': `Verwijder ${name}` }))),
        settings.names.length < MAX_TEAMS && button(`${kind()} toevoegen`, () => { settings.names.push(`${kind()} ${settings.names.length + 1}`); fixNames(); render(); })),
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
      button(busy || 'Start het spel', startGame, { class: 'primary', disabled: Boolean(busy) })),
  ];
}

/* ---------- Meespelen met telefoons ---------- */

const players = (team) => (room?.net ? [...room.net.conns].filter((c) => c.team === team).length : 0);

// Lege en dubbele namen voorkomen; telefoons vinden hun team na verversen terug op naam.
function fixNames() {
  const seen = new Set();
  settings.names = settings.names.map((raw, i) => {
    const base = raw.trim() || `${kind()} ${i + 1}`;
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
  const names = game ? game.teams.map((t) => t.name) : settings.names;
  // In teams mag je altijd aansluiten; speel je alleen, dan kun je alleen je eigen plek terugpakken.
  const free = names.filter((n, i) => (settings.solo ? game && !players(i) : true));
  const view = { you: team, lobby: !game, solo: settings.solo, free, busy: Boolean(busy), playing };
  if (!game) return { ...view, key: 'lobby', teams: settings.names.map((name) => ({ name })) };
  const shown = game.phase === 'reveal';
  const t = game.current;
  return {
    ...view,
    key: `${game.turn}-${game.deck.length}`,
    target: game.target, turn: game.turn, phase: game.phase, slot: game.slot, steal: game.steal, winners: game.winners,
    teams: game.teams.map(({ name, jokers, cards }) => ({ name, jokers, cards: cards.map(({ year, title, artist, image, n }) => ({ year, title, artist, image, n })) })),
    track: shown ? { year: t.year, title: t.title, artist: t.artist, image: t.image } : null,
    winner: shown ? rules.cardWinner(game) : null,
    named: shown && game.named,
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
  if (settings.solo && i >= 0 && conn.team !== i && players(i)) {
    if (!back) return conn.send({ type: 'error', text: 'Die naam is al bezet. Kies een andere.' });
  }
  if (i < 0 && !game && name && !busy) {
    // Eerst een ongebruikte "Team 1"-plek vullen, anders een team erbij.
    i = names.findIndex((n, k) => PLACEHOLDER.test(n) && !players(k));
    if (i < 0 && names.length < MAX_TEAMS) i = names.length;
    if (i >= 0) { names[i] = name; fixNames(); }
  }
  if (i < 0) {
    if (!back) conn.send({ type: 'error', text: game ? 'Het spel is al bezig. Meedoen kan bij het volgende spel.' : 'Er is nu geen plek vrij.' });
    return;
  }
  conn.team = i;
}

// Telefoons mogen alleen wat hun team op dat moment mag.
function onPhone(conn, msg) {
  if (msg.type === 'guess') return takeGuess(conn.team, msg.guess);
  if (msg.type === 'join') joinTeam(conn, msg.name, msg.back);
  else if (msg.type === 'leave' && !game) conn.team = null;
  else if (msg.type === 'playlist') return suggest(conn, msg.link);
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
  // Lege plekken vallen weg zodra er telefoons meedoen; anders krijgt niemand een beurt.
  if (settings.names.some((_, i) => players(i))) {
    for (let i = settings.names.length - 1; i >= 0; i--) if (PLACEHOLDER.test(settings.names[i]) && !players(i)) removeTeam(i);
  }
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
    for (const team of fresh.teams) team.cards[0].year = await resolveYear(team.cards[0]);
    game = fresh;
    newTurn();
  });
}

async function suggest(conn, link) {
  const id = sp.parsePlaylistId(String(link ?? '').slice(0, 300));
  const answer = (type, text) => conn.open && conn.send({ type, text });
  if (game || conn.team == null) return;
  if (!id) return answer('error', 'Dit is geen link naar een Spotify-playlist.');
  const by = settings.names[conn.team];
  try {
    suggestion = { playlist: await sp.getPlaylist(id), by };
    answer('info', `“${suggestion.playlist.name}” is voorgesteld aan de host.`);
    render();
  } catch {
    answer('error', 'De host kan deze playlist niet openen. Is hij openbaar?');
  }
}

function hostInvite() {
  const url = `${sp.redirectUri}?app=${sp.getClientId()}`;
  return h('details', {}, h('summary', {}, 'Iemand anders laten hosten'),
    h('p', {}, 'Stuur deze link. Diegene logt in met een eigen Spotify Premium-account en kiest een eigen playlist.'),
    h('code', {}, url),
    button('Kopieer link', () => navigator.clipboard.writeText(url).then(() => toast('Link gekopieerd.'), () => toast('Kopiëren lukt niet. Selecteer de link hierboven.'))),
    h('p', { class: 'hint' }, 'Voeg het account eerst toe bij User Management in het Spotify-dashboard. Spotify staat maximaal 5 accounts toe.'));
}

// Alleen wie aan de beurt is raadt titel en artiest, tot de plek vastligt. Komt binnen tijdens het typen.
function takeGuess(team, guess) {
  if (game?.phase !== 'listen' || team !== game.turn) return;
  const text = (v) => String(v ?? '').slice(0, 100);
  game.guess = { title: text(guess?.title), artist: text(guess?.artist) };
  save('gl.game', game);
}

/* ---------- Speelwereld (stage.js) ---------- */

let stage = null;      // pas laden als er gespeeld wordt
let stageFailed = false;
const useStage = () => Boolean(game) && !stageFailed;

function loadStage() {
  if (stage || stageFailed) return;
  import('./stage.js').then(async (module) => {
    await module.start(document.getElementById('stage'));
    stage = module;
    render();
  }).catch((err) => { // zonder WebGL blijft het gewone scherm over
    console.error(err);
    stageFailed = true;
    render();
  });
}

function sceneFor(team) {
  const turn = game.turn;
  const mark = (slot, i) => ({ slot, name: game.teams[i].name, thief: i !== turn });
  const marks = [];
  let piece = null;
  if (game.phase === 'listen') piece = mark(game.slot, turn);
  else if (game.slot !== null) marks.push(mark(game.slot, turn));
  if (game.steal) marks.push(mark(game.steal.slot, game.steal.team));
  else if (stealing !== null) piece = mark(null, stealing);
  const winner = game.phase === 'reveal' ? rules.cardWinner(game) : null;
  return {
    key: `${turn}-${game.deck.length}-${game.current?.id}`, team: team.name, cards: team.cards, piece, marks, playing,
    reveal: game.phase === 'reveal' && { card: game.current, since: revealedAt, outcome: winner === null ? 'lost' : 'won', thief: winner !== null && winner !== turn ? game.teams[winner].name : null },
    over: game.phase === 'over' && game.winners.flatMap((i) => game.teams[i].cards),
    canPick: (i) => !busy && (stealing === null || i !== game.slot),
    pick: chooseSlot,
  };
}

// Bediening over de speelwereld heen. De plekken staan er ook als gewone knoppen in, voor toetsenbord en schermlezer.
function slotButtons(team, scene) {
  return h('ul', { class: 'keys' }, Array.from({ length: team.cards.length + 1 }, (_, i) => scene.piece && scene.canPick(i) &&
    h('li', { class: 'slot' }, button(`Plaats ${where(team.cards, i)}`, () => chooseSlot(i), { 'aria-pressed': String(scene.piece.slot === i) }))));
}

const playHud = () => button(playing ? 'Pauze' : 'Speel af', () => togglePlay(false), { class: playing ? 'play hot' : 'play', disabled: Boolean(busy) });

function hud() {
  const team = game.teams[game.turn];
  const scene = sceneFor(team);
  const over = game.phase === 'over';
  const top = h('div', { class: 'hud-top' },
    h('ul', { class: 'players' }, game.teams.map((t, i) => h('li', { class: !over && i === game.turn ? 'active' : '' },
      h('strong', {}, t.name), h('span', {}, `${t.cards.length}/${game.target}`), h('small', {}, t.jokers === 1 ? '1 joker' : `${t.jokers} jokers`)))),
    !over && h('div', { class: 'tools' },
      button(sound.isMuted() ? 'Geluidjes uit' : 'Geluidjes aan', () => { sound.setMuted(!sound.isMuted()); render(); }),
      button('Telefoons', () => { showRoom = !showRoom; if (showRoom && !room) openRoom(); render(); }, { 'aria-pressed': String(showRoom) }),
      button('Stop', quit)));
  const dialog = showRoom && !over && h('div', { class: 'sheet' }, roomPanel(), button('Sluiten', () => { showRoom = false; render(); }, { class: 'primary' }));
  return [top, dialog, slotButtons(team, scene), h('div', { class: `hud-bottom ${game.phase}` }, hudBottom(team))];
}

function hudBottom(team) {
  const wait = Boolean(busy);
  if (game.phase === 'over') {
    return [h('h2', {}, winText(game.winners, game.teams)), h('div', { class: 'acts' }, button('Nieuw spel', quit, { class: 'primary' }))];
  }
  if (game.phase === 'listen') {
    return [timer(left),
      h('h2', {}, game.slot === null ? `${team.name}, waar hoort dit nummer?` : `${where(team.cards, game.slot)}?`),
      h('div', { class: 'acts' }, playHud(), button(game.slot === null ? 'Kies een plek' : 'Zet vast', lock, { class: 'primary', disabled: game.slot === null || wait })),
      h('div', { class: 'minor' },
        started && button('Vanaf het begin', () => togglePlay(true)),
        button('Ander nummer (1 joker)', () => { rules.skip(game); newTurn(); }, { disabled: team.jokers < 1 || wait }),
        button('Nummer speelt niet', () => { rules.replaceTrack(game); newTurn(); }, { disabled: wait, title: 'Ander nummer zonder joker' }))];
  }
  if (game.phase === 'steal') {
    const thief = game.steal && game.teams[game.steal.team];
    return [timer(left),
      h('h2', {}, stealing !== null ? `${game.teams[stealing].name}, hang jouw lampion op` : thief ? `${thief.name} kaapt mee!` : 'Wie durft te kapen?'),
      !thief && h('div', { class: 'acts thieves' }, game.teams.map((t, i) => rules.canSteal(game, i) &&
        button(`${t.name} kaapt`, () => { stealing = stealing === i ? null : i; render(); }, { 'aria-pressed': String(stealing === i), disabled: wait }))),
      h('div', { class: 'acts' }, playHud(), button(busy || 'Onthul', reveal, { class: 'primary', disabled: wait })),
      thief && h('div', { class: 'minor' }, button('Toch niet kapen', () => { game.steal = null; save('gl.game', game); render(); }, { disabled: wait }))];
  }
  const t = game.current;
  const winner = rules.cardWinner(game);
  const g = game.guess;
  return h('div', { class: 'after answer', style: `${elapsed(revealedAt)};--wait:${stage?.REVEAL_TIME ?? 0}s` },
    h('p', { class: winner === null ? 'verdict' : 'verdict good', role: 'status' }, verdictText(winner, game.turn, game.teams)),
    h('div', { class: 'track' }, t.image && h('img', { src: t.image, alt: '' }),
      h('div', {}, h('h2', {}, t.title), h('p', {}, t.artist, ', ', h('b', { class: 'year' }, t.year)),
        (g?.title || g?.artist) && h('small', {}, `Gok: ${g.title || '?'} van ${g.artist || '?'}`))),
    h('div', { class: 'acts' }, playHud(), button('Volgende beurt', next, { class: 'primary' })),
    h('div', { class: 'minor' },
      button(game.named ? `${team.name} krijgt 1 joker` : 'Titel en artiest goed? +1 joker', () => { game.named = !game.named; save('gl.game', game); render(); }, { 'aria-pressed': String(game.named) }),
      yearFix(t)));
}

// Hoeveel ruimte laat de bediening over voor de wereld? Bij de onthulling telt de uitslag pas later mee.
function drawStage() {
  const on = useStage();
  document.body.classList.toggle('playing', on);
  if (!on) return stage?.hide();
  if (!stage) return loadStage();
  const top = app.querySelector('.hud-top').getBoundingClientRect().bottom;
  const bottom = app.querySelector('.hud-bottom').getBoundingClientRect().top;
  stage.update(sceneFor(game.teams[game.turn]), { top: top + 10, bottom: Math.max(bottom, top + 200) });
}
addEventListener('resize', () => { if (useStage()) drawStage(); });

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
  if (game.current) [game.current, ...game.deck.slice(0, 2)].forEach((t) => resolveYear(t));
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
  game.current.year = await resolveYear(game.current);
  game.phase = 'reveal';
  scrollTo(0, 0);
  game.named = guessIsRight(game.guess, game.current);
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
  const turn = game.teams.indexOf(team);
  const mark = (slot, i) => ({ slot, name: game.teams[i].name, thief: i !== turn, key: game.deck.length });
  const marks = [];
  let piece = null;
  if (game.phase === 'listen') piece = mark(game.slot, turn);
  else if (game.slot !== null) marks.push(mark(game.slot, turn));
  if (game.steal) marks.push(mark(game.steal.slot, game.steal.team));
  else if (stealing !== null) piece = mark(null, stealing);
  const fresh = game.phase === 'reveal' && { card: game.current, won: rules.cardWinner(game) !== null };
  return dial(team.cards, { piece, marks, fresh, canPick: (i) => !busy && (stealing === null || i !== game.slot), pick: chooseSlot });
}

const playButton = (props = {}) => button(playing ? 'Pauze' : 'Speel af', () => togglePlay(false), { disabled: Boolean(busy), ...props });
const bigPlay = () => roseButton(playing, () => togglePlay(false), { disabled: Boolean(busy) });

const listenScreen = (team) => [
  h('div', { class: 'tune' }, bigPlay(),
    h('div', {}, timer(left),
      h('h2', {}, team.name, ', waar hoort dit nummer?'),
      h('p', {}, 'Luister en zet de kaart op de goede plek.'),
      started && button('Vanaf het begin', () => togglePlay(true), { class: 'quiet' }))),
  h('h3', {}, `Tijdlijn van ${team.name}`),
  teamDial(team),
  h('div', { class: 'row' },
    button('Ander nummer (1 joker)', () => { rules.skip(game); newTurn(); }, { disabled: team.jokers < 1 || Boolean(busy) }),
    button('Nummer speelt niet? Sla over zonder joker', () => { rules.replaceTrack(game); newTurn(); }, { class: 'quiet', disabled: Boolean(busy) })),
  h('div', { class: 'bar' }, button(game.slot === null ? 'Kies eerst een plek' : `Zet vast: ${where(team.cards, game.slot)}`, lock, { class: 'primary', disabled: game.slot === null || Boolean(busy) })),
];

function stealScreen(team) {
  const thief = game.steal && game.teams[game.steal.team];
  return [
    h('div', { class: 'tune' }, bigPlay(),
      h('div', {}, timer(left),
        h('h2', {}, stealing !== null ? `${game.teams[stealing].name}, kies een andere plek` : thief ? `${thief.name} kaapt mee` : 'Wil iemand kapen?'),
        h('p', {}, `${game.slot === null ? `${team.name} koos geen plek. ` : ''}Kapen kost 1 joker. Zat ${team.name} fout en jij goed, dan is de kaart van jou.`),
        game.steal && button('Toch niet kapen', () => { game.steal = null; save('gl.game', game); render(); }, { class: 'quiet', disabled: Boolean(busy) }),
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
  const g = game.guess;
  return [
    h('h3', {}, `Tijdlijn van ${team.name}`), teamDial(team),
    h('div', { class: 'answer', style: elapsed(revealedAt) },
      h('div', { class: 'after' },
        h('div', { class: 'reveal' },
          t.image && cover(t.image),
          h('div', {}, h('p', { class: 'year' }, t.year), h('h2', {}, t.title), h('p', {}, t.artist))),
        h('p', { class: winner === null ? 'verdict' : 'verdict good', role: 'status' }, verdictText(winner, game.turn, game.teams)),
        (g?.title || g?.artist) && h('p', {}, `${team.name} gokte: ${g.title || '?'} van ${g.artist || '?'}`),
        h('div', { class: 'row' }, button(`${team.name} wist titel en artiest: 1 joker erbij`, () => {
          game.named = !game.named;
          save('gl.game', game);
          render();
        }, { 'aria-pressed': String(game.named) })),
        yearFix(t))),
    h('div', { class: 'bar' }, button('Volgende beurt', next, { class: 'primary' }), playButton()),
  ];
}

function gameScreen() {
  if (game.phase === 'over') {
    return [header(), winScreen(game.winners, game.teams, game.target),
      !game.current && h('p', {}, 'Alle nummers uit de playlist zijn op.'),
      scores(game.teams, game.target, -1),
      game.winners.map((i) => dial(game.teams[i].cards)),
      miniLines(game.teams, game.winners),
      h('div', { class: 'bar' }, button('Nieuw spel', quit, { class: 'primary' }))];
  }
  const screen = { listen: listenScreen, steal: stealScreen, reveal: revealScreen }[game.phase];
  return [
    header(button('Telefoons', () => { showRoom = !showRoom; if (showRoom && !room) openRoom(); render(); }, { 'aria-pressed': String(showRoom) }), button('Stop', quit)),
    showRoom && roomPanel(),
    scores(game.teams, game.target, game.turn),
    screen(game.teams[game.turn]),
    miniLines(game.teams, [game.turn]),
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
  const screen = !sp.loggedIn() ? loginScreen() : game ? (useStage() ? hud() : gameScreen()) : playlist ? setupScreen() : playlistScreen();
  show(app, screen);
  fly(app, game?.phase === 'reveal' && !useStage() ? revealedAt : 0);
  drawStage();
  broadcast();
}

try {
  await sp.handleRedirect();
} catch (err) { toast(err.message); }
render();
if (sp.loggedIn() && load('gl.room', null)) openRoom(load('gl.room', null));
