// De speelwereld: een avond rond het kampvuur. De tijdlijn is een lichtsnoer met lampionnen.
// app.js vertelt via update() wat er is; dit bestand tekent en meldt via pick() wat de speler doet.
import { Application, Container, Sprite, Texture, Text, Graphics } from './vendor/pixi.min.mjs';
import { fits } from './game.js';
import { play as sound } from './sound.js';

const COLORS = { 1950: '#b98cff', 1960: '#ff5d73', 1970: '#ff9440', 1980: '#ff8fc0', 1990: '#3fd6d0', 2000: '#6aa2ff', 2010: '#6fdc8c', 2020: '#ffd24d' };
const colorOf = (year) => COLORS[Math.min(2020, Math.max(1950, Math.floor(year / 10) * 10))];
const TITLE = { fontFamily: 'Grandstander, sans-serif', fontWeight: '700' };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const back = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
const part = (t, from, to) => clamp((t - from) / (to - from), 0, 1);

/* ---------- Tekeningen ---------- */

function paint(w, h, draw, scale = 2) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * scale);
  c.height = Math.ceil(h * scale);
  const g = c.getContext('2d');
  g.scale(scale, scale);
  draw(g, w, h);
  return Texture.from({ resource: c, resolution: scale });
}

const shade = (hex, amount) => { // amount < 0 donkerder, > 0 lichter
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.round(amount < 0 ? v * (1 + amount) : v + (255 - v) * amount);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

const LW = 120;
const LH = 156;
const lanterns = new Map();
// Papieren lampion met ribben, houten ringen en een kwastje.
function lanternTexture(color, lit) {
  const key = `${color}-${lit}`;
  if (!lanterns.has(key)) {
    lanterns.set(key, paint(LW, LH, (g) => {
      const body = new Path2D('M34 16C10 24 3 48 3 70C3 94 12 115 34 122H86C108 115 117 94 117 70C117 48 110 24 86 16Z');
      const light = g.createRadialGradient(60, 76, 6, 60, 70, 74);
      light.addColorStop(0, lit ? shade(color, 0.72) : shade(color, 0.16));
      light.addColorStop(0.5, lit ? shade(color, 0.22) : color);
      light.addColorStop(1, shade(color, lit ? -0.18 : -0.35));
      g.fillStyle = light;
      g.fill(body);
      g.save();
      g.clip(body);
      for (let i = 0; i < 8; i++) { // ribben
        const y = 24 + i * 13;
        g.strokeStyle = 'rgba(60,20,50,.17)';
        g.lineWidth = 2;
        g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(60, y + 7, 120, y); g.stroke();
        g.strokeStyle = 'rgba(255,255,255,.2)';
        g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(0, y + 2); g.quadraticCurveTo(60, y + 9, 120, y + 2); g.stroke();
      }
      const side = g.createLinearGradient(0, 0, 120, 0);
      side.addColorStop(0, 'rgba(50,12,60,.4)'); side.addColorStop(0.22, 'rgba(50,12,60,0)'); side.addColorStop(0.8, 'rgba(50,12,60,0)'); side.addColorStop(1, 'rgba(50,12,60,.45)');
      g.fillStyle = side; g.fillRect(0, 0, 120, 140);
      g.restore();
      for (const y of [10, 118]) { g.fillStyle = '#4a2438'; g.beginPath(); g.roundRect(32, y, 56, 10, 4); g.fill(); g.fillStyle = '#8a4a55'; g.fillRect(36, y + 1.5, 48, 2.5); }
      g.strokeStyle = '#4a2438'; g.lineWidth = 3; g.beginPath(); g.moveTo(60, 10); g.lineTo(60, 0); g.stroke();
      g.strokeStyle = lit ? shade(color, 0.3) : '#8a5a68'; g.lineWidth = 2;
      for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(60, 128); g.quadraticCurveTo(60 + i * 2, 140, 60 + i * 3.2, 153 - Math.abs(i)); g.stroke(); }
    }));
  }
  return lanterns.get(key);
}

const tex = {};
function makeTextures() {
  tex.glow = paint(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.5)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  }, 1);
  tex.spot = paint(LW, LH, (g) => {
    g.strokeStyle = '#ffe9c4'; g.fillStyle = 'rgba(255,233,196,.13)'; g.lineWidth = 3.5; g.setLineDash([9, 8]);
    const p = new Path2D('M34 16C10 24 3 48 3 70C3 94 12 115 34 122H86C108 115 117 94 117 70C117 48 110 24 86 16Z');
    g.fill(p); g.stroke(p); g.setLineDash([]); g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(60, 56); g.lineTo(60, 84); g.moveTo(46, 70); g.lineTo(74, 70); g.stroke();
  });
  tex.logs = paint(150, 50, (g) => {
    for (const [a, c] of [[0.2, '#4a2233'], [-0.2, '#63303c']]) {
      g.save(); g.translate(75, 30); g.rotate(a); g.fillStyle = c; g.beginPath(); g.roundRect(-62, -9, 124, 18, 9); g.fill();
      g.fillStyle = 'rgba(255,170,90,.35)'; g.beginPath(); g.roundRect(-54, -8, 108, 4, 2); g.fill();
      g.fillStyle = '#c98a5e'; g.beginPath(); g.ellipse(61 * Math.sign(a), 0, 5, 8.5, 0, 0, 7); g.fill(); g.restore();
    }
  });
  tex.flame = paint(64, 96, (g) => {
    const r = g.createRadialGradient(32, 66, 2, 32, 56, 42);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.5, 'rgba(255,255,255,.75)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.beginPath(); g.moveTo(32, 0); g.bezierCurveTo(40, 30, 62, 42, 58, 68); g.bezierCurveTo(54, 100, 10, 100, 6, 68); g.bezierCurveTo(2, 46, 26, 36, 32, 0); g.fill();
  });
}

// Het landschap wordt één keer per schermmaat geschilderd.
function paintWorld(W, H, ground) {
  const u = clamp(Math.min(W, H) / 700, 0.6, 1.9);
  const hill = (g, base, amp, seed, top, bottom) => {
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W + 8; x += 8) g.lineTo(x, base - amp * (Math.sin(x / (210 * u) + seed) + 0.5 * Math.sin(x / (87 * u) + seed * 2.3)));
    g.lineTo(W, H); g.closePath();
    const f = g.createLinearGradient(0, base - amp * 1.5, 0, H);
    f.addColorStop(0, top); f.addColorStop(1, bottom);
    g.fillStyle = f; g.fill();
  };
  const pine = (g, x, y, s, color) => {
    g.fillStyle = color;
    for (let i = 0; i < 5; i++) {
      const w = (14 + i * 9) * s;
      const t = y - (150 - i * 26) * s;
      g.beginPath(); g.moveTo(x, t - 26 * s); g.quadraticCurveTo(x + w * 0.35, t, x + w, t + 20 * s); g.quadraticCurveTo(x, t + 11 * s, x - w, t + 20 * s); g.quadraticCurveTo(x - w * 0.35, t, x, t - 26 * s); g.fill();
    }
    g.fillRect(x - 4 * s, y - 32 * s, 8 * s, 34 * s);
  };
  const person = (g, x, y, s, color, hair, face, guitar) => { // zittend, met vuurlicht aan de kant van het vuur
    g.save(); g.translate(x, y); g.scale(s * face, s);
    g.fillStyle = '#2c1533'; g.beginPath(); g.roundRect(-30, -12, 62, 14, 7); g.fill();
    g.fillStyle = '#35203f'; g.beginPath(); g.moveTo(-14, -14); g.quadraticCurveTo(14, -30, 30, -16); g.lineTo(34, 4); g.lineTo(23, 4); g.lineTo(18, -10); g.lineTo(-12, -6); g.fill();
    const b = g.createLinearGradient(-20, 0, 20, 0); b.addColorStop(0, shade(color, -0.55)); b.addColorStop(1, color);
    g.fillStyle = b; g.beginPath(); g.moveTo(-18, -8); g.bezierCurveTo(-22, -44, -10, -56, 2, -56); g.bezierCurveTo(14, -56, 18, -40, 15, -8); g.fill();
    const f = g.createLinearGradient(-12, 0, 14, 0); f.addColorStop(0, '#7c4450'); f.addColorStop(1, '#ffc08a');
    g.fillStyle = f; g.beginPath(); g.arc(3, -68, 13, 0, 7); g.fill();
    g.fillStyle = hair; g.beginPath(); g.arc(0, -71, 14, 2.4, 6); g.quadraticCurveTo(4, -74, -8, -62); g.fill();
    if (guitar) {
      g.save(); g.translate(8, -27); g.rotate(-0.32); g.fillStyle = '#c9743a'; g.beginPath(); g.ellipse(-6, 0, 13, 11, 0, 0, 7); g.ellipse(9, 0, 9, 8, 0, 0, 7); g.fill();
      g.fillStyle = '#4a2233'; g.beginPath(); g.arc(-1, 0, 4, 0, 7); g.fill(); g.fillRect(14, -2.5, 34, 5); g.fillRect(46, -4.5, 9, 9); g.restore();
    } else { g.strokeStyle = shade(color, -0.15); g.lineWidth = 8; g.lineCap = 'round'; g.beginPath(); g.moveTo(6, -44); g.lineTo(22, -26); g.stroke(); }
    g.restore();
  };
  return { u, sky: paint(W, H, (g) => {
    const s = g.createLinearGradient(0, 0, 0, ground);
    s.addColorStop(0, '#2a1a5e'); s.addColorStop(0.38, '#6a2f86'); s.addColorStop(0.68, '#d2577f'); s.addColorStop(0.88, '#ff9a6b'); s.addColorStop(1, '#ffd08a');
    g.fillStyle = s; g.fillRect(0, 0, W, H);
    let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,244,220,${rnd() * 0.8})`; g.beginPath(); g.arc(rnd() * W, rnd() * ground * 0.45, (0.6 + rnd() * 1.2) * u, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(255,190,170,.2)';
    for (let i = 0; i < 6; i++) { const [x, y, w] = [rnd() * W, ground * (0.3 + rnd() * 0.38), (140 + rnd() * 220) * u]; for (let k = 0; k < 4; k++) { g.beginPath(); g.ellipse(x + (k - 1.5) * w * 0.2, y - (k % 2) * 6 * u, w * 0.26, 11 * u, 0, 0, 7); g.fill(); } }
    hill(g, ground - 112 * u, 26 * u, 1, '#b04a86', '#5d2a6c');
    hill(g, ground - 62 * u, 22 * u, 4, '#74337c', '#3f1f57');
    for (let i = 0; i < W / (44 * u); i++) { const x = i * 44 * u + rnd() * 24 * u; pine(g, x, ground - (30 + rnd() * 20) * u, (0.3 + rnd() * 0.28) * u, '#4b2361'); }
  }, 1.5), land: paint(W, H, (g) => {
    hill(g, ground - 6 * u, 7 * u, 2, '#46235c', '#1e1034');
    const fx = W * 0.5; const warm = g.createRadialGradient(fx, ground + 12 * u, 0, fx, ground + 12 * u, 270 * u);
    warm.addColorStop(0, 'rgba(255,150,70,.6)'); warm.addColorStop(1, 'rgba(255,120,80,0)');
    g.save(); g.globalCompositeOperation = 'source-atop'; g.fillStyle = warm; g.fillRect(0, 0, W, H); g.restore();
    pine(g, -6 * u, ground + 34 * u, 2.5 * u, '#23113c'); pine(g, W + 6 * u, ground + 36 * u, 2.7 * u, '#23113c');
    if (W > 620) { // tent
      const x = W * 0.84; const t = g.createLinearGradient(x - 90 * u, 0, x + 80 * u, 0);
      t.addColorStop(0, '#ff9d5c'); t.addColorStop(1, '#8a3560'); g.fillStyle = t;
      g.beginPath(); g.moveTo(x - 92 * u, ground + 12 * u); g.quadraticCurveTo(x - 30 * u, ground - 40 * u, x - 6 * u, ground - 104 * u); g.quadraticCurveTo(x + 40 * u, ground - 40 * u, x + 96 * u, ground + 12 * u); g.fill();
      g.fillStyle = '#ffdc8f'; g.beginPath(); g.moveTo(x - 40 * u, ground + 12 * u); g.quadraticCurveTo(x - 14 * u, ground - 34 * u, x - 6 * u, ground - 86 * u); g.quadraticCurveTo(x + 6 * u, ground - 30 * u, x + 10 * u, ground + 12 * u); g.fill();
    }
    const d = Math.min(W * 0.34, 128 * u);
    person(g, fx - d, ground + 16 * u, 1.05 * u, '#3fb7b0', '#2b1430', 1, true);
    person(g, fx + d, ground + 16 * u, 1.05 * u, '#ff6f6f', '#5b2a22', -1, false);
    if (W > 620) { person(g, fx - d * 1.75, ground + 10 * u, 0.96 * u, '#ffc04d', '#1f1026', 1, false); person(g, fx + d * 1.72, ground + 9 * u, 0.98 * u, '#7c8cff', '#2b1430', -1, false); }
  }, 1.5) };
}

/* ---------- Toneel ---------- */

let app;
let view = null; // wat app.js het laatst vertelde
let world;       // geschilderde lagen
let area = { top: 90, bottom: 500 }; // vrije ruimte tussen de bediening
let size = '';
let painted = {};
const lamps = new Map(); // key → lampion
const spots = [];
const layer = {};
let particles = [];
let ropePoints = [];
let scrollX = 0;
let drag = null;
let pan = null;
let near = null;
let wave = 0;
let flash = 0;
const done = new Set(); // geluiden en vonken die bij deze onthulling al geweest zijn

class Lamp extends Container {
  constructor(card) {
    super();
    this.glow = new Sprite({ texture: tex.glow, anchor: 0.5, blendMode: 'add', alpha: 0 });
    this.body = new Sprite({ anchor: { x: 0.5, y: 0 } });
    this.big = new Text({ text: '?', style: { ...TITLE, fontSize: 64, fill: '#3a1530' }, resolution: 3, anchor: 0.5, y: 68 });
    this.small = new Text({ text: '', style: { ...TITLE, fontSize: 11.5, fill: '#3a1530', align: 'center', wordWrap: true, wordWrapWidth: 92, lineHeight: 12.5 }, resolution: 3, anchor: { x: 0.5, y: 0 }, y: 78 });
    this.glow.y = 70;
    this.glow.width = this.glow.height = 330;
    this.addChild(this.glow, this.body, this.big, this.small);
    this.seed = Math.random() * 7;
    this.show(card);
  }

  show(card, lit = true) {
    const key = card ? `${card.year}-${lit}` : 'dicht';
    if (this.face === key) return;
    this.face = key;
    const color = card ? colorOf(card.year) : '#f3dcc0';
    this.body.texture = lanternTexture(color, Boolean(card) && lit);
    this.glow.tint = color;
    this.lit = Boolean(card) && lit;
    this.big.text = card ? String(card.year) : '?';
    this.big.style.fontSize = card ? 37 : 64;
    this.big.y = card ? 56 : 70;
    const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trim()}…` : s);
    this.small.text = card ? `${short(card.title.replace(/\s+-\s.*$/, ''), 26)}\n${short(card.artist, 14)}` : '';
  }

  tag(name, color) { // naamkaartje aan de kwast
    if (this.tagged === name) return;
    this.tagged = name;
    this.label?.destroy({ children: true });
    this.label = null;
    if (!name) return;
    this.label = new Container({ y: 148 });
    const text = new Text({ text: name.length > 14 ? `${name.slice(0, 13)}…` : name, style: { ...TITLE, fontSize: 17, fill: '#fff' }, resolution: 3, anchor: 0.5, y: 2 });
    this.label.addChild(new Graphics().roundRect(-text.width / 2 - 11, -13, text.width + 22, 28, 9).fill(color), text);
    this.addChild(this.label);
  }
}

const W = () => app.screen.width;
const H = () => app.screen.height;
const unit = () => clamp(Math.min((area.bottom - area.top) * 0.33, W() * 0.46, 240), 78, 240) / LH;
const ropeY = (x) => area.top + 8 + Math.sin((clamp(x, 0, W()) / W()) * Math.PI) * Math.min(38, (area.bottom - area.top) * 0.08)
  + (calm ? 0 : Math.sin(performance.now() / 1100 + x / 190) * 3 + Math.sin(x / 50 - performance.now() / 70) * 12 * wave);
const ground = () => Math.max(area.bottom - 26, H() * 0.55);

function burst(x, y, color, count, { speed = 5, up = 1, life = 60, scale = 0.2 } = {}) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * 7;
    const s = new Sprite({ texture: tex.glow, anchor: 0.5, blendMode: 'add', tint: color, x, y });
    layer.sparks.addChild(s);
    particles.push({ s, vx: Math.cos(a) * speed * Math.random(), vy: Math.sin(a) * speed * Math.random() - up, life, age: 0, scale: scale * (0.4 + Math.random()), g: 0.045 });
  }
}

// Waar hangt alles? Kaarten, open plekken en geplaatste lampions op volgorde.
function layout() {
  const { cards, piece, marks, reveal } = view;
  const k = unit();
  const wide = LW * k * 1.1;
  const open = Boolean(piece) && !reveal;
  const home = reveal ? trueSlot() : null;
  const items = [];
  for (let i = 0; i <= cards.length; i++) {
    const mark = marks.find((m) => m.slot === i);
    if (reveal && i === home) items.push({ type: 'home', w: wide });
    else if (piece?.slot === i) items.push({ type: 'piece', slot: i, w: wide });
    else if (mark) items.push({ type: 'mark', mark, slot: i, w: wide });
    else if (open && view.canPick(i)) items.push({ type: 'spot', slot: i, w: wide * (drag ? 0.72 : 0.56) });
    if (i < cards.length) items.push({ type: 'card', card: cards[i], w: wide });
  }
  const total = items.reduce((sum, it) => sum + it.w, 0);
  const room = W() - 24;
  const shrink = clamp(room / total, 0.74, 1);
  const length = total * shrink;
  const over = Math.max(0, length - room) / 2;
  scrollX = clamp(scrollX, -over, over);
  let x = W() / 2 - length / 2 - scrollX;
  for (const it of items) { it.x = x + (it.w * shrink) / 2; x += it.w * shrink; }
  return { items, k: k * shrink, over };
}
function trueSlot() {
  const { cards, marks, reveal } = view;
  const right = (i) => fits(cards, i, reveal.card.year);
  return marks.map((m) => m.slot).find(right) ?? Array.from({ length: cards.length + 1 }, (_, i) => i).find(right);
}

function lamp(key, card) {
  let l = lamps.get(key);
  if (!l) {
    l = new Lamp(card);
    l.fresh = true;
    lamps.set(key, l);
    layer.lamps.addChild(l);
  }
  l.used = true;
  return l;
}
// Op een trager toestel meer stappen per beeld, zodat alles even snel beweegt.
const steps = () => clamp(Math.round(app.ticker.deltaTime), 1, 6);
// Veert naar zijn plek; nieuwe lampions zakken van boven in beeld.
function settle(l, x, y, scale, speed = 0.16) {
  if (l.fresh) { l.position.set(x, calm ? y : -200 - Math.abs(x - W() / 2) * 0.5); l.scale.set(scale); l.fresh = false; l.alpha = 1; }
  for (let i = 0; i < steps(); i++) {
    l.vx = ((l.vx ?? 0) + (x - l.x) * speed * 0.55) * 0.68;
    l.vy = ((l.vy ?? 0) + (y - l.y) * speed * 0.55) * 0.68;
    l.x += l.vx; l.y += l.vy;
  }
  l.scale.set(mix(l.scale.x, scale, 0.2));
  const sway = calm ? 0 : Math.sin(performance.now() / 900 + l.seed) * 0.035;
  l.rotation = mix(l.rotation, clamp(sway - l.vx * 0.018, -0.5, 0.5), 0.2);
  const shine = l.lit ? 0.42 + (calm ? 0 : Math.sin(performance.now() / 330 + l.seed * 9) * 0.05) + wave * 0.3 : 0;
  l.glow.alpha = mix(l.glow.alpha, shine, 0.12);
}

const FLY = 4300;
export const REVEAL_TIME = calm ? 0 : 3.9; // seconden tot de uitslag in beeld mag
const once = (name, fn) => { const k = `${view.key}-${name}`; if (!done.has(k)) { done.add(k); fn(); } };

// De onthulling is een filmpje op basis van de klok; opnieuw tekenen verstoort het niet.
function animateReveal(items, k) {
  const { card, since, outcome, thief } = view.reveal;
  const t = calm ? FLY : Date.now() - since;
  const skip = t > FLY + 400;
  const home = items.find((i) => i.type === 'home');
  const origin = items.find((i) => i.mark && !i.mark.thief) ?? { x: W() / 2 };
  const l = lamp('mystery', null);
  layer.top.addChild(l);
  l.fresh = false;
  l.tag(null);
  const from = { x: origin === home ? home.x : origin.x, y: ropeY(origin.x) };
  const mid = { x: W() / 2, y: mix(area.top, area.bottom, 0.16) };
  const bigK = clamp(((area.bottom - area.top) * 0.62) / LH, k * 1.2, k * 2.3);
  const end = { x: home.x, y: ropeY(home.x) };
  layer.dim.alpha = skip ? 0 : 0.5 * part(t, 0, 500) * (1 - part(t, 2900, 3500));
  if (!skip) once('rise', () => sound('rise'));
  if (t < 1900) { // omhoog, spanning
    const p = ease(part(t, 0, 650));
    const tremble = calm ? 0 : part(t, 600, 1900) ** 2;
    l.show(null);
    l.position.set(mix(from.x, mid.x, p) + Math.sin(t / 17) * 5 * tremble, mix(from.y, mid.y, p));
    l.scale.set(mix(k, bigK, p) * (1 + tremble * 0.07));
    l.rotation = Math.sin(t / 23) * 0.05 * tremble;
    l.glow.tint = '#fff0c8';
    l.glow.alpha = tremble * 0.6;
    if (t > 600) { l.big.style.fontSize = 37; l.big.text = String(1950 + (Math.floor(t / 45) * 37) % 77); } // jaren flitsen voorbij
    l.face = 'rolt';
    return;
  }
  const lost = outcome === 'lost';
  const landed = t >= 3700;
  l.show(card, !(lost && landed));
  if (!skip) once('light', () => { sound('light'); flash = 1; burst(mid.x, mid.y + 70 * bigK, colorOf(card.year), 60, { speed: 11, life: 70, scale: 0.28 }); });
  const pop = back(part(t, 1900, 2250));
  const p = ease(part(t, 2900, 3650));
  const lift = Math.sin(p * Math.PI) * 60;
  l.position.set(mix(mid.x, end.x, p), mix(mid.y, end.y, p) - lift);
  l.scale.set(mix(bigK * (1 + (1 - pop) * 0.5), k, p));
  l.rotation = landed ? Math.sin(t / 260) * 0.12 * Math.exp(-(t - 3700) / 900) : (end.x - mid.x) * 0.0006 * Math.sin(p * Math.PI);
  l.glow.alpha = lost && landed ? 0 : 0.6;
  if (!landed) return;
  if (!skip) {
    once('land', () => {
      sound(lost ? 'miss' : 'good');
      if (lost) burst(end.x, end.y + 60 * k, '#8a7aa8', 26, { speed: 3, up: 1.6, scale: 0.3 });
      else { wave = 1; burst(end.x, end.y + 60 * k, '#ffe08a', 46, { speed: 7, up: 2 }); }
    });
  }
  if (lost) { // gedoofd: waait weg
    const q = part(t, 4200, 5600);
    l.x += q * q * W() * 0.5; l.y -= q * 90; l.rotation += q * 0.9; l.alpha = 1 - q;
    if (calm) l.alpha = 0.5;
  } else l.tag(thief ?? view.team, thief ? '#3d2a8c' : '#d23f5f');
}

function frame() {
  if (!view || document.hidden) return;
  const now = performance.now();
  resize();
  wave *= 0.965;
  flash *= 0.9;
  layer.flash.alpha = flash * 0.55;
  lamps.forEach((l) => { l.used = false; });
  spots.forEach((s) => { s.visible = false; });
  if (view.over) frameOver(now);
  else framePlay(now);
  lamps.forEach((l, key) => { // wat weg mag, zweeft omhoog
    if (l.used) return;
    l.y -= 16; l.alpha -= 0.05;
    if (l.alpha <= 0 || calm) { l.destroy({ children: true }); lamps.delete(key); }
  });
  drawFire(now);
  particles = particles.filter((p) => {
    p.age++; p.vy += p.g; p.vx *= 0.97; p.s.x += p.vx; p.s.y += p.vy;
    const q = 1 - p.age / p.life;
    p.s.scale.set(p.scale * (0.4 + q * 0.6)); p.s.alpha = q;
    if (p.age < p.life) return true;
    p.s.destroy(); return false;
  });
}

function framePlay() {
  const { piece, reveal } = view;
  const { items, k, over } = layout();
  layer.hint.visible = false;
  layer.rope.clear();
  ropePoints = Array.from({ length: 41 }, (_, i) => (W() / 40) * i);
  for (const [width, color, dy] of [[5, '#2a1238', 2], [2.5, '#e9b27a', 0]]) {
    ropePoints.forEach((x, i) => (i ? layer.rope.lineTo(x, ropeY(x) + dy) : layer.rope.moveTo(x, ropeY(x) + dy)));
    layer.rope.stroke({ width, color });
  }
  if (!reveal) layer.dim.alpha = mix(layer.dim.alpha, 0, 0.1);
  let count = 0;
  for (const it of items) {
    it.y = ropeY(it.x);
    if (it.type === 'card') it.key = `${view.team}-${it.card.id}`;
    if (it.type === 'card') settle(lamp(`${view.team}-${it.card.id}`, it.card), it.x, it.y, k);
    if (it.type === 'mark' && !reveal) { const l = lamp(it.mark.thief ? 'thief' : 'mystery', null); l.tag(it.mark.name, it.mark.thief ? '#3d2a8c' : '#d23f5f'); settle(l, it.x, it.y, k); }
    if (it.type === 'mark' && reveal) { // hier hing de gok
      const s = spot(count++); s.position.set(it.x, it.y); s.scale.set(k); s.alpha = 0.5;
    }
    if (it.type === 'spot') {
      const s = spot(count++);
      const hot = near === it.slot;
      s.position.set(it.x, it.y);
      s.scale.set(mix(s.scale.x, k * (hot ? 0.86 : drag ? 0.62 : 0.5), 0.3));
      s.alpha = mix(s.alpha, hot ? 1 : drag ? 0.85 : 0.6, 0.3);
      s.tint = hot ? '#ffd24d' : '#ffffff';
    }
  }
  view.hung = items.filter((i) => i.type === 'card');
  view.spots = items.filter((i) => i.type === 'spot' || i.type === 'piece');
  if (reveal) { animateReveal(items, k); return; }
  if (!piece) return;
  const l = lamp(piece.thief ? 'thief' : 'mystery', null);
  l.show(null);
  l.tag(piece.name, piece.thief ? '#3d2a8c' : '#d23f5f');
  layer.top.addChild(l);
  if (drag?.moved) {
    if (drag.x < 50) scrollX = clamp(scrollX - 7 * steps(), -over, over);
    if (drag.x > W() - 50) scrollX = clamp(scrollX + 7 * steps(), -over, over);
    find();
    settle(l, drag.x, drag.y - 60 * k, k * 1.12, 0.55);
    return;
  }
  const placed = items.find((i) => i.type === 'piece');
  if (placed) { settle(l, placed.x, placed.y, k * 1.04); return; }
  const rest = { x: W() / 2, y: area.bottom - LH * k * 1.5 - 22 + (calm ? 0 : Math.sin(performance.now() / 500) * 6) };
  settle(l, rest.x, rest.y, k * 1.16);
  layer.hint.visible = true;
  layer.hint.position.set(W() / 2, rest.y - 20);
}

function frameOver(now) {
  layer.rope.clear();
  layer.hint.visible = false;
  layer.dim.alpha = 0;
  view.over.forEach((card, i) => { // de lampions van de winnaar stijgen op
    const l = lamp(`over-${card.id}`, card);
    const speed = 0.035 + (i % 5) * 0.008;
    const span = H() + 320;
    const k = unit() * (0.62 + ((i * 7) % 5) * 0.13);
    l.fresh = false;
    l.position.set(W() * (0.08 + ((i * 0.618) % 1) * 0.84) + Math.sin(now / 1500 + i) * 24, calm ? H() * (0.15 + ((i * 0.37) % 0.5)) : H() + 60 - ((now * speed + i * 190) % span));
    l.scale.set(k);
    l.rotation = Math.sin(now / 1200 + i) * 0.09;
    l.glow.alpha = 0.5;
  });
  if (!calm && !view.idle && Math.random() < 0.035) burst(Math.random() * W(), Math.random() * H() * 0.4, Object.values(COLORS)[Math.floor(Math.random() * 8)], 40, { speed: 8, up: 0.5, life: 85 });
}

function spot(i) {
  spots[i] ??= layer.spots.addChild(new Sprite({ texture: tex.spot, anchor: { x: 0.5, y: 0 }, alpha: 0 }));
  spots[i].visible = true;
  return spots[i];
}

function drawFire(now) {
  const power = view.playing ? 1 : 0.55; // het vuur leeft op als de muziek speelt
  const beat = calm ? 0 : view.playing ? Math.sin(now / 240) * 0.09 : 0;
  layer.fire.power = mix(layer.fire.power ?? 0.5, power, 0.05);
  const p = layer.fire.power;
  const u = world.u;
  layer.fire.position.set(W() / 2, ground() + 8 * u);
  layer.flames.forEach((f, i) => {
    const s = (1 - i * 0.17) * p * u;
    f.scale.set(s * (1.15 + (calm ? 0 : Math.sin(now / 110 + i * 2) * 0.08)), s * (1.35 + beat + (calm ? 0 : Math.sin(now / 150 + i * 1.7) * 0.14)));
    f.x = (i % 2 ? 1 : -1) * i * 7 * u;
    f.skew.x = calm ? 0 : Math.sin(now / 260 + i) * 0.12;
  });
  layer.halo.width = layer.halo.height = (440 + beat * 300) * u * (0.6 + p * 0.5);
  layer.halo.alpha = 0.25 + p * 0.25;
  if (!calm && Math.random() < 0.1 + p * 0.3) {
    burst(layer.fire.x + (Math.random() - 0.5) * 30 * u, layer.fire.y - 50 * u, '#ffb060', 1, { speed: 1.2, up: 1.6 + p * 1.4, life: 95, scale: 0.09 });
    particles.at(-1).g = -0.006;
  }
}

function resize() {
  const key = `${W()}x${H()}x${Math.round(ground())}`;
  if (key === size) return;
  const old = world;
  // Op een startscherm schuift de adresbalk in en uit: dan volstaat oprekken.
  const stretch = old && view.idle && painted.w === W() && Math.abs(painted.h - H()) < 140;
  size = key;
  if (!stretch) { world = paintWorld(W(), H(), ground()); painted = { w: W(), h: H() }; }
  for (const name of ['sky', 'land']) { layer[name].texture = world[name]; layer[name].setSize(W(), H()); }
  if (!stretch) { old?.sky.destroy(true); old?.land.destroy(true); }
  layer.dim.setSize(W(), H()); layer.flash.setSize(W(), H());
}

/* ---------- Aanraken ---------- */

function find() {
  let best = Infinity;
  let found = null;
  for (const s of view.spots ?? []) {
    const d = Math.hypot(s.x - drag.x, (s.y + 50 - drag.y) * 0.6);
    if (d < best) { best = d; found = s.slot; }
  }
  const next = best < LW * unit() * 1.5 ? found : null;
  if (next !== near && next !== null) sound('hover');
  near = next;
}
function down(e) {
  if (!view || view.over) return;
  const [x, y] = [e.clientX, e.clientY];
  const l = lamps.get(view.piece?.thief ? 'thief' : 'mystery');
  const k = unit();
  if (view.piece && l && Math.abs(x - l.x) < LW * k * 0.7 && y > l.y - 20 && y < l.y + LH * k * 1.35) {
    drag = { x, y, sx: x, sy: y, moved: false };
    app.canvas.setPointerCapture(e.pointerId);
    sound('grab');
  } else pan = { x, sx: x, sy: y, start: scrollX, moved: false };
}
function move(e) {
  if (drag) {
    Object.assign(drag, { x: e.clientX, y: e.clientY });
    if (Math.hypot(drag.x - drag.sx, drag.y - drag.sy) > 7) drag.moved = true;
  } else if (pan) {
    if (Math.abs(e.clientX - pan.sx) > 7) pan.moved = true;
    if (pan.moved) scrollX = pan.start - (e.clientX - pan.sx);
  }
}
function up(e) {
  const { type } = e;
  let slot = null;
  if (drag?.moved) { if (view.piece) find(); slot = near; }
  else if ((drag || (pan && !pan.moved)) && type === 'pointerup') { // tikken: op een open plek, of op een lampion om die te bekijken
    const k = unit();
    const hit = [...(view.spots ?? []), ...(view.hung ?? [])].filter((s) => Math.abs(s.x - e.clientX) < LW * k * 0.46 && e.clientY > s.y - 20 && e.clientY < s.y + LH * k).sort((a, b) => Math.abs(a.x - e.clientX) - Math.abs(b.x - e.clientX))[0];
    if (hit?.type === 'spot') slot = hit.slot;
    if (hit?.card) { lamps.get(hit.key).vy = -9 * k; sound('grab'); }
    if (slot === null) view.inspect(hit?.card ?? null);
  }
  drag = pan = near = null;
  if (type === 'pointerup' && slot !== null && slot !== view?.piece?.slot) { sound('hang'); wave = 0.35; view.pick(slot); }
}

/* ---------- Voor app.js ---------- */

let starting;
export function start(container) {
  starting ??= (async () => {
    await document.fonts.load('700 20px Grandstander');
    app = new Application();
    await app.init({ resizeTo: window, resolution: Math.min(devicePixelRatio, 2), autoDensity: true, antialias: true, background: '#2a1a5e', preference: 'webgl' });
    container.append(app.canvas);
    makeTextures();
    const full = (tint) => new Sprite({ texture: Texture.WHITE, tint, alpha: 0 });
    layer.sky = new Sprite(); layer.land = new Sprite();
    layer.halo = new Sprite({ texture: tex.glow, anchor: 0.5, tint: '#ff8a3c', blendMode: 'add', y: -30 });
    layer.flames = ['#ff5a2b', '#ff9a3c', '#ffd25c', '#fff3c0'].map((tint) => new Sprite({ texture: tex.flame, anchor: { x: 0.5, y: 0.95 }, tint }));
    layer.fire = new Container();
    layer.fire.addChild(layer.halo, new Sprite({ texture: tex.logs, anchor: { x: 0.5, y: 0.6 } }), ...layer.flames);
    layer.hint = new Text({ text: 'Hang de lampion in het snoer', style: { ...TITLE, fontSize: 19, fill: '#fff6e0', stroke: { color: '#3a1749', width: 5 } }, resolution: 2, anchor: 0.5 });
    Object.assign(layer, { rope: new Graphics(), spots: new Container(), lamps: new Container(), dim: full('#170a2c'), top: new Container(), sparks: new Container(), flash: full('#fff4d8') });
    app.stage.addChild(layer.sky, layer.land, layer.fire, layer.rope, layer.spots, layer.lamps, layer.dim, layer.hint, layer.sparks, layer.top, layer.flash);
    app.ticker.maxFPS = 60;
    app.ticker.add(frame);
    app.canvas.addEventListener('pointerdown', down);
    app.canvas.addEventListener('pointermove', move);
    app.canvas.addEventListener('pointerup', up);
    app.canvas.addEventListener('pointercancel', up);
  })();
  return starting;
}

// next: { key, team, cards, piece, marks, reveal, over, playing, canPick, pick }
export function update(next, hud) {
  if (!app) return;
  if (view?.team !== next.team) scrollX = 0;
  if (view && view.key !== next.key) lamps.forEach((l, key) => { if (['mystery', 'thief'].includes(key)) { lamps.delete(key); l.destroy({ children: true }); } });
  // Tot het volgende beeld gelden de oude plekken nog, anders gaat een tik precies nu verloren.
  const same = view?.key === next.key && view.piece?.slot === next.piece?.slot;
  view = same ? { ...next, hung: view.hung, spots: view.spots } : next;
  if (!next.piece) drag = null;
  area = hud;
  app.ticker.start();
}
// Plekken op het scherm, voor de tests.
export const positions = () => ({ hung: (view?.hung ?? []).map(({ x, y, card }) => ({ x, y, title: card.title })), spots: (view?.spots ?? []).map(({ slot, x, y, type }) => ({ slot, x, y, type })), lamp: (({ x, y }) => ({ x, y }))(lamps.get('mystery') ?? {}), k: unit(), area });
