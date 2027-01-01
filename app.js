import * as sp from './spotify.js';
import * as rules from './game.js';
import { CLIENT_ID } from './config.js';
import { resolveYear, saveYear } from './years.js';

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
const load = (key, fallback) => JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
const save = (key, value) => localStorage.setItem(key, JSON.stringify(value));

const settings = { names: ['Team 1', 'Team 2'], target: 10, jokers: 2, lookup: true, device: 'browser', ...load('gl.settings', {}) };
let game = load('gl.game', null);
let playlists = null;
let playlist = null;
let devices = [];
let filter = '';
let busy = '';      // tekst zolang er iets loopt
let playing = false;
let started = false; // is het huidige nummer al gestart?
let stealing = null; // team dat een kaapplek kiest
let namedIt = false;

/* ---------- Hulpjes ---------- */

// Alle tekst gaat via textContent: playlistnamen en titels zijn invoer van buiten.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}
const button = (label, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, label);

let toastTimer;
function toast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 7000);
}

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

/* ---------- Schermen ---------- */

const header = (...extra) => h('header', {}, h('h1', {}, 'Worshipster'), h('div', { class: 'row' }, extra));

function loginScreen() {
  const input = h('input', { id: 'client', value: sp.getClientId(), autocomplete: 'off', spellcheck: 'false', required: true });
  const submit = (e) => {
    e.preventDefault();
    const id = input.value.trim();
    if (!/^[0-9a-f]{32}$/i.test(id)) return toast('Een Client ID bestaat uit 32 letters en cijfers.');
    run('Naar Spotify…', () => sp.login(id));
  };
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
        : ownApp),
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
  const update = (key, value) => { settings[key] = value; save('gl.settings', settings); };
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
          h('input', { value: name, maxlength: 24, 'aria-label': `Naam ${i + 1}`, onchange: (e) => { settings.names[i] = e.target.value.trim() || `Team ${i + 1}`; update('names', settings.names); } }),
          settings.names.length > 1 && button('Weg', () => { settings.names.splice(i, 1); update('names', settings.names); render(); }, { 'aria-label': `Verwijder ${name}` }))),
        settings.names.length < 8 && button('Team toevoegen', () => { settings.names.push(`Team ${settings.names.length + 1}`); update('names', settings.names); render(); })),
      h('div', { class: 'cols' }, number('target', 'Kaarten om te winnen', 3, 20), number('jokers', 'Jokers bij de start', 0, rules.MAX_JOKERS)),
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

function startGame() {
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
    const next = rules.createGame({ names: settings.names, target: settings.target, jokers: settings.jokers, deck: rules.shuffle(tracks) });
    busy = 'Beginjaren opzoeken…';
    render();
    for (const team of next.teams) team.cards[0].year = await resolveYear(team.cards[0], settings.lookup);
    game = next;
    newTurn();
  });
}

/* ---------- Spel ---------- */

function newTurn() {
  if (started && playing) sp.pause().catch(() => {});
  playing = started = namedIt = false;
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
      playing = started = true;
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

const reveal = () => run('Jaar opzoeken…', async () => {
  game.current.year = await resolveYear(game.current, settings.lookup);
  game.phase = 'reveal';
  stealing = null;
  save('gl.game', game);
});

function quit() {
  if (game.phase !== 'over' && !confirm('Dit spel stoppen?')) return;
  if (playing) sp.pause().catch(() => {});
  playing = started = false;
  game = null;
  localStorage.removeItem('gl.game');
  render();
}

function dial(team) {
  const picking = game.phase === 'listen' || stealing !== null;
  const slot = (i) => {
    const mine = game.slot === i;
    const stolen = game.steal?.slot === i;
    const open = picking && !busy && !(stealing !== null && mine);
    const [a, b] = [team.cards[i - 1], team.cards[i]];
    const where = !a ? `vóór ${b.year}` : !b ? `na ${a.year}` : `tussen ${a.year} en ${b.year}`;
    return h('li', { class: 'slot' }, button(
      mine ? team.name : stolen ? game.teams[game.steal.team].name : '',
      () => chooseSlot(i),
      { disabled: !open, class: mine ? 'mine' : stolen ? 'stolen' : '', 'aria-label': `Plaats ${where}`, 'aria-pressed': String(mine || stolen) }));
  };
  return h('ol', { class: 'dial' }, slot(0), team.cards.flatMap((c, i) => [
    h('li', { class: 'card' }, h('b', {}, c.year), h('span', {}, c.title), h('small', {}, c.artist)),
    slot(i + 1),
  ]));
}

function scores() {
  return h('ul', { class: 'scores' }, game.teams.map((t, i) =>
    h('li', { class: i === game.turn && game.phase !== 'over' ? 'active' : '' },
      h('strong', {}, t.name), h('span', {}, `${t.cards.length} van ${game.target}`), h('small', {}, `${t.jokers} ${t.jokers === 1 ? 'joker' : 'jokers'}`))));
}

function listenPanel(team) {
  return h('div', { class: 'panel' },
    h('div', { class: 'radio' },
      button(playing ? 'Pauze' : 'Speel af', () => togglePlay(false), { class: 'play', disabled: Boolean(busy) }),
      started && button('Vanaf het begin', () => togglePlay(true))),
    h('div', {},
      h('h2', {}, `${team.name}, waar hoort dit nummer?`),
      h('p', {}, game.slot === null ? 'Luister en kies hieronder een plek op je tijdlijn.' : 'Plek gekozen. Je kunt nog wisselen.'),
      h('div', { class: 'row' },
        button('Zet vast', () => {
          game.phase = 'steal';
          if (!game.teams.some((_, i) => rules.canSteal(game, i))) return reveal();
          save('gl.game', game);
          render();
        }, { class: 'primary', disabled: game.slot === null || Boolean(busy) }),
        button('Ander nummer (1 joker)', () => { rules.skip(game); newTurn(); }, { disabled: team.jokers < 1 || Boolean(busy) }),
        button('Speelt niet af? Vervang gratis', () => { rules.replaceTrack(game); newTurn(); }, { class: 'quiet', disabled: Boolean(busy) }))));
}

function stealPanel() {
  const thief = game.steal && game.teams[game.steal.team];
  return h('div', { class: 'panel' },
    h('div', { class: 'radio' }, button(playing ? 'Pauze' : 'Speel af', () => togglePlay(false), { class: 'play', disabled: Boolean(busy) })),
    h('div', {},
      h('h2', {}, stealing !== null ? `${game.teams[stealing].name}, kies een andere plek` : thief ? `${thief.name} kaapt mee` : 'Wil iemand kapen?'),
      h('p', {}, 'Kapen kost 1 joker. Zat het team aan de beurt fout en jij goed, dan krijg jij de kaart.'),
      h('div', { class: 'row' },
        !game.steal && game.teams.map((t, i) => rules.canSteal(game, i) &&
          button(`${t.name} kaapt`, () => { stealing = stealing === i ? null : i; render(); }, { 'aria-pressed': String(stealing === i), disabled: Boolean(busy) })),
        button(busy || 'Onthul', reveal, { class: 'primary', disabled: Boolean(busy) }))));
}

function revealPanel(team) {
  const t = game.current;
  const winner = rules.cardWinner(game);
  const fix = (e) => {
    const year = parseInt(e.target.value, 10);
    if (year >= 1900 && year <= new Date().getFullYear() + 1) {
      t.year = year;
      saveYear(t.id, year);
      save('gl.game', game);
    }
    render();
  };
  return h('div', { class: 'panel reveal' },
    t.image && h('img', { src: t.image, alt: '' }),
    h('div', {},
      h('p', { class: 'year' }, t.year),
      h('h2', {}, t.title),
      h('p', {}, t.artist),
      h('p', { class: winner === null ? 'verdict' : 'verdict good', role: 'status' },
        winner === null ? 'Mis. Niemand krijgt deze kaart.' : winner === game.turn ? `Goed! De kaart is voor ${team.name}.` : `Gekaapt! De kaart is voor ${game.teams[winner].name}.`),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: namedIt, onchange: (e) => { namedIt = e.target.checked; } }),
        h('span', {}, `${team.name} wist titel en artiest (+1 joker, maximaal ${rules.MAX_JOKERS})`)),
      h('div', { class: 'row' }, h('label', { for: 'year' }, 'Jaar verbeteren'), h('input', { id: 'year', type: 'number', value: t.year, onchange: fix })),
      h('div', { class: 'row' },
        button('Volgende beurt', () => { rules.endTurn(game, namedIt); newTurn(); }, { class: 'primary' }),
        button(playing ? 'Pauze' : 'Speel af', () => togglePlay(false)))));
}

function gameScreen() {
  const team = game.teams[game.turn];
  if (game.phase === 'over') {
    const names = game.winners.map((i) => game.teams[i].name).join(' en ');
    return [header(), scores(), h('section', {},
      h('h2', { class: 'big' }, `${names} ${game.winners.length > 1 ? 'winnen' : 'wint'}!`),
      !game.current && h('p', {}, 'Alle nummers uit de playlist zijn op.'),
      game.winners.map((i) => dial(game.teams[i])),
      button('Nieuw spel', quit, { class: 'primary' }))];
  }
  return [
    header(button('Stop spel', quit)),
    scores(),
    game.phase === 'listen' ? listenPanel(team) : game.phase === 'steal' ? stealPanel() : revealPanel(team),
    h('h3', {}, `Tijdlijn van ${team.name}`),
    dial(team),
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
  const scroll = app.querySelector('.dial')?.scrollLeft ?? 0;
  app.replaceChildren(...screen.filter(Boolean));
  const dialEl = app.querySelector('.dial');
  if (dialEl) dialEl.scrollLeft = scroll;
}

try {
  await sp.handleRedirect();
} catch (err) { toast(err.message); }
render();
