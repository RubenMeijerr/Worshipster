// Spelgeluiden, ter plekke gemaakt: geen bestanden nodig. Kort en zacht, want de muziek gaat voor.
let ctx;
// Op de telefoon van een medespeler standaard uit, anders klinkt alles door elkaar.
let muted = (localStorage.getItem('gl.mute') ?? (new URLSearchParams(location.search).has('kamer') ? '1' : '0')) === '1';
export const isMuted = () => muted;
export function setMuted(value) { muted = value; localStorage.setItem('gl.mute', value ? '1' : '0'); }

function tone(freq, { at = 0, length = 0.4, type = 'triangle', gain = 0.16, to = freq } = {}) {
  const t = ctx.currentTime + at;
  const osc = new OscillatorNode(ctx, { type, frequency: freq });
  const vol = new GainNode(ctx, { gain: 0 });
  osc.frequency.exponentialRampToValueAtTime(to, t + length);
  vol.gain.setValueAtTime(0, t);
  vol.gain.linearRampToValueAtTime(gain, t + 0.01);
  vol.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(vol).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + length);
}
function air({ at = 0, length = 0.5, from = 300, to = 2400, gain = 0.12 } = {}) {
  const t = ctx.currentTime + at;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / data.length);
  const src = new AudioBufferSourceNode(ctx, { buffer });
  const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: from, Q: 1.2 });
  filter.frequency.exponentialRampToValueAtTime(to, t + length);
  src.connect(filter).connect(new GainNode(ctx, { gain })).connect(ctx.destination);
  src.start(t);
}
const SOUNDS = {
  grab: () => tone(330, { length: 0.12, to: 440 }),
  hover: () => tone(660, { length: 0.07, gain: 0.05 }),
  hang: () => { tone(440, { length: 0.25 }); tone(660, { at: 0.06, length: 0.3 }); },
  rise: () => { air({ length: 0.7 }); for (let i = 0; i < 9; i++) tone(180 + i * 26, { at: 0.35 + i * 0.1, length: 0.09, gain: 0.07 }); },
  light: () => { air({ length: 0.5, from: 900, to: 5000, gain: 0.2 }); [392, 494, 587, 784].forEach((f, i) => tone(f, { at: i * 0.05, length: 0.9, gain: 0.1 })); },
  good: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.09, length: 0.7, gain: 0.12 })),
  miss: () => { tone(294, { length: 0.35 }); tone(208, { at: 0.2, length: 0.7, to: 150 }); air({ at: 0.15, length: 0.8, from: 1500, to: 200 }); },
};
export function play(name) {
  if (muted) return;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume();
  SOUNDS[name]();
}
