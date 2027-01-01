// Rechtstreekse verbinding tussen hoofdscherm en telefoons (WebRTC via PeerJS).
import { PEER_OPTIONS } from './config.js';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const peerId = (code) => `worshipster-${code}`;
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => LETTERS[b % 32]).join('');
export const cleanCode = (text) => text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

let library;
const loadPeer = () => (library ??= new Promise((resolve, reject) => {
  const script = document.createElement('script');
  script.src = 'vendor/peerjs.min.js';
  script.onload = () => resolve(window.Peer);
  script.onerror = () => { library = null; reject(new Error('Meespelen kon niet laden. Controleer je internet.')); };
  document.head.append(script);
}));

// Hoofdscherm. on: { ready, message(conn, data), leave(conn), error(tekst) }
export async function hostRoom(code, on) {
  const Peer = await loadPeer();
  const conns = new Set();
  let peer;
  let closed = false;
  let timer;
  const drop = (conn) => { if (conns.delete(conn)) { conn.close(); on.leave(conn); } };
  const again = () => { clearTimeout(timer); timer = setTimeout(open, 3000); };
  function open() {
    if (closed) return;
    peer?.destroy();
    peer = new Peer(peerId(code), PEER_OPTIONS);
    peer.on('open', on.ready);
    peer.on('connection', (conn) => {
      conn.seen = Date.now();
      conn.on('open', () => conns.add(conn));
      conn.on('data', (data) => {
        conn.seen = Date.now();
        if (data?.type === 'ping') conn.send({ type: 'pong' });
        else if (data && typeof data === 'object') on.message(conn, data);
      });
      conn.on('close', () => drop(conn));
      conn.on('error', () => drop(conn));
    });
    // Bestaande telefoons blijven verbonden; alleen nieuwe hebben de koppelserver nodig.
    peer.on('disconnected', () => { if (!closed && !peer.destroyed) setTimeout(() => !closed && !peer.destroyed && peer.disconnected && peer.reconnect(), 3000); });
    peer.on('error', (err) => {
      // Na verversen houdt de server de oude kamer nog even bezet.
      if (err.type === 'unavailable-id' || !peer.open && conns.size === 0) {
        if (err.type !== 'unavailable-id') on.error('De kamer kan geen verbinding maken. Ik blijf het proberen.');
        again();
      }
    });
  }
  const sweep = setInterval(() => conns.forEach((c) => Date.now() - c.seen > 40_000 && drop(c)), 10_000);
  open();
  return {
    conns,
    close() { closed = true; clearTimeout(timer); clearInterval(sweep); peer.destroy(); },
  };
}

// Telefoon. Blijft vanzelf opnieuw verbinden. on: { open, message(data), status(tekst) }
export async function joinRoom(code, on) {
  const Peer = await loadPeer();
  let peer;
  let conn;
  let seen = 0;
  let retryAt = 0;
  function connect() {
    seen = Date.now();
    retryAt = 0;
    peer?.destroy();
    const mine = peer = new Peer(PEER_OPTIONS);
    const lost = (text) => {
      if (mine !== peer || retryAt) return;
      on.status(text);
      retryAt = Date.now() + 2500;
    };
    mine.on('open', () => {
      if (mine !== peer) return;
      const c = conn = mine.connect(peerId(code), { reliable: true });
      c.on('open', () => { seen = Date.now(); on.open(); });
      c.on('data', (data) => { seen = Date.now(); if (data?.type !== 'pong') on.message(data); });
      c.on('close', () => lost('Verbinding kwijt. Opnieuw verbinden…'));
    });
    mine.on('error', (err) => lost(err.type === 'peer-unavailable'
      ? `Kamer ${code} niet gevonden. Staat het hoofdscherm aan?`
      : 'Geen verbinding. Ik probeer het opnieuw…'));
  }
  const check = () => {
    if (retryAt ? Date.now() > retryAt : Date.now() - seen > 15_000) {
      on.status('Opnieuw verbinden…');
      connect();
    } else if (conn?.open) conn.send({ type: 'ping' });
  };
  setInterval(check, 3000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  connect();
  return { send(data) { if (conn?.open) conn.send(data); else on.status('Nog niet verbonden.'); } };
}
