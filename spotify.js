import { CLIENT_ID } from './config.js';

const API = 'https://api.spotify.com/v1';
const ACCOUNTS = 'https://accounts.spotify.com';
const SCOPES = [
  'playlist-read-private', 'playlist-read-collaborative',
  'user-read-playback-state', 'user-modify-playback-state',
  'streaming', 'user-read-email', 'user-read-private', // vereist door de Web Playback SDK
].join(' ');

export const redirectUri = location.origin + location.pathname.replace(/index\.html$/, '');
export const getClientId = () => localStorage.getItem('gl.client') || CLIENT_ID;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const b64url = (bytes) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(48)));

/* ---------- Inloggen (Authorization Code + PKCE, dus zonder client secret) ---------- */

let token = JSON.parse(localStorage.getItem('gl.token') || 'null');
let refreshing = null;

export const loggedIn = () => Boolean(token);

export function logout() {
  token = null;
  localStorage.removeItem('gl.token');
}

export async function login(clientId) {
  localStorage.setItem('gl.client', clientId);
  const verifier = random();
  const state = random();
  sessionStorage.setItem('gl.pkce', JSON.stringify({ verifier, state }));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  location.assign(`${ACCOUNTS}/authorize?` + new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: redirectUri, scope: SCOPES, state,
    code_challenge_method: 'S256', code_challenge: b64url(new Uint8Array(hash)),
  }));
}

async function requestToken(params) {
  const res = await fetch(`${ACCOUNTS}/api/token`, {
    method: 'POST',
    body: new URLSearchParams({ client_id: getClientId(), ...params }),
  });
  if (!res.ok) {
    if (res.status < 500) logout();
    throw new Error('Inloggen bij Spotify is mislukt of verlopen. Log opnieuw in.');
  }
  const data = await res.json();
  token = {
    access: data.access_token,
    refresh: data.refresh_token ?? token?.refresh,
    expires: Date.now() + data.expires_in * 1000,
  };
  localStorage.setItem('gl.token', JSON.stringify(token));
}

export async function handleRedirect() {
  const query = new URLSearchParams(location.search);
  if (!query.has('code') && !query.has('error')) return;
  history.replaceState(null, '', redirectUri);
  const saved = JSON.parse(sessionStorage.getItem('gl.pkce') || 'null');
  sessionStorage.removeItem('gl.pkce');
  if (query.has('error')) throw new Error('Je hebt Spotify geen toegang gegeven.');
  if (!saved || saved.state !== query.get('state')) throw new Error('De login klopte niet. Probeer het opnieuw.');
  await requestToken({
    grant_type: 'authorization_code', code: query.get('code'),
    redirect_uri: redirectUri, code_verifier: saved.verifier,
  });
}

async function accessToken() {
  if (!token) throw new Error('Log eerst in bij Spotify.');
  if (Date.now() > token.expires - 60_000) {
    refreshing ??= requestToken({ grant_type: 'refresh_token', refresh_token: token.refresh })
      .finally(() => { refreshing = null; });
    await refreshing;
  }
  return token.access;
}

/* ---------- API ---------- */

export class SpotifyError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function api(path, { method = 'GET', body } = {}, tries = 3) {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${await accessToken()}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  if (res.status === 429 && tries > 1) {
    const seconds = Number(res.headers.get('Retry-After')) || 2;
    if (seconds <= 30) {
      await wait(seconds * 1000);
      return api(path, { method, body }, tries - 1);
    }
  }
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* spelerverzoeken geven soms geen JSON terug */ }
  if (!res.ok) throw new SpotifyError(res.status, data?.error?.message || `Spotify gaf fout ${res.status}`);
  return data;
}

async function allPages(path, onProgress) {
  const out = [];
  for (let offset = 0; ; offset += 50) {
    const page = await api(`${path}?limit=50&offset=${offset}`);
    out.push(...page.items);
    onProgress?.(out.length, page.total);
    if (!page.next) return out;
  }
}

// `items` heette vóór februari 2026 `tracks`; we accepteren beide.
const toPlaylist = (p) => ({
  id: p.id,
  name: p.name,
  owner: p.owner?.display_name ?? '',
  total: (p.items ?? p.tracks)?.total ?? null,
  image: p.images?.at(-1)?.url ?? null,
});

export const getPlaylists = async () => (await allPages('/me/playlists')).filter(Boolean).map(toPlaylist);
export const getPlaylist = async (id) => toPlaylist(await api(`/playlists/${id}`));

export function parsePlaylistId(text) {
  return text.match(/playlist[/:]([A-Za-z0-9]{16,})/)?.[1] ?? null;
}

export function toTracks(entries) {
  const seen = new Set();
  return entries.flatMap((entry) => {
    const t = entry?.item ?? entry?.track;
    const year = parseInt(t?.album?.release_date, 10);
    if (!t?.id || t.is_local || entry.is_local || t.type !== 'track' || !(year > 0)) return [];
    const key = `${t.name}|${t.artists[0]?.name}`.toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    return [{
      id: t.id, uri: t.uri, title: t.name, year,
      mainArtist: t.artists[0]?.name ?? '',
      artist: t.artists.map((a) => a.name).join(', '),
      image: t.album.images?.[0]?.url ?? null,
    }];
  });
}

export const getTracks = async (id, onProgress) => toTracks(await allPages(`/playlists/${id}/items`, onProgress));

/* ---------- Afspelen: in deze browser (SDK) of op een ander apparaat (Connect) ---------- */

export const getDevices = async () =>
  (await api('/me/player/devices')).devices.filter((d) => d.id && !d.is_restricted && d.id !== browserId);

let player = null;
let browserId = null;
let connecting = null;

function connectBrowser() {
  connecting ??= new Promise((resolve, reject) => {
    const fail = (message) => reject(new Error(message));
    setTimeout(() => fail('De Spotify-speler in deze browser reageert niet. Kies een ander apparaat.'), 20_000);
    window.onSpotifyWebPlaybackSDKReady = () => {
      player = new window.Spotify.Player({
        name: 'Worshipster',
        volume: 0.8,
        getOAuthToken: (cb) => accessToken().then(cb, () => {}),
      });
      player.addListener('ready', ({ device_id }) => { browserId = device_id; resolve(device_id); });
      player.addListener('initialization_error', () => fail('Deze browser kan Spotify niet afspelen. Kies een ander apparaat.'));
      player.addListener('authentication_error', () => fail('Spotify weigert de login. Log uit en opnieuw in.'));
      player.addListener('account_error', () => fail('Voor afspelen is Spotify Premium nodig.'));
      player.connect();
    };
    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.onerror = () => fail('De Spotify-speler kon niet laden. Staat er een adblocker aan?');
    document.head.append(script);
  }).catch((err) => {
    connecting = null;
    player?.disconnect();
    player = null;
    throw err;
  });
  return connecting;
}

export const warmUp = (device) => (device === 'browser' ? connectBrowser() : Promise.resolve(device));

// iPad en iPhone laten geluid alleen toe vanuit een tik. Elke tik geeft de speler daarom toestemming, tot er echt muziek klinkt.
let heard = false;
document.addEventListener('click', () => { if (!heard) player?.activateElement(); }, true);

// Spotify meldt ook succes als de browser het geluid tegenhoudt. Dus: kijken of het nummer echt loopt.
async function confirmPlaying() {
  let state = null;
  for (let i = 0; i < 12; i++) {
    state = await player.getCurrentState();
    if (state && !state.paused) { heard = true; return true; }
    if (state && i === 4) player.resume().catch(() => {}); // geladen maar stil: zelf op play drukken
    await wait(300);
  }
  return state ? false : null; // null: er staat hier niets klaar
}

// Zonder uri: hervatten.
export async function play(device, uri) {
  const here = device === 'browser';
  if (here) player?.activateElement(); // moet direct in de klik gebeuren (iOS)
  const resumed = here && player && !uri; // idem
  if (resumed) player.resume().catch(() => {});
  const id = await warmUp(device);
  const request = () => api(`/me/player/play?device_id=${encodeURIComponent(id)}`, {
    method: 'PUT', body: uri ? { uris: [uri], position_ms: 0 } : undefined,
  });
  let ok = resumed ? await confirmPlaying() : null;
  if (ok === null) {
    try {
      await request();
    } catch (err) {
      if (err.status === 404 && !here) throw new Error('Apparaat niet gevonden. Open Spotify daar even en probeer opnieuw.');
      if (err.status !== 404) throw err;
      await wait(1500); // net aangemeld apparaat is soms nog niet bekend
      await request();
    }
    ok = !here || await confirmPlaying();
  }
  if (!ok) throw Object.assign(new Error('Het nummer staat klaar, maar dit apparaat houdt het geluid tegen. Tik hier nog een keer op Speel af.'), { ready: true });
}

export async function pause() {
  try {
    await api('/me/player/pause', { method: 'PUT' });
  } catch (err) {
    if (err.status !== 403 && err.status !== 404) throw err; // er speelde al niets meer
  }
}
