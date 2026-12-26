// 음악과 박자 시계. 'random'은 매 판 새로 작곡하고, 'file'은 고른 파일의 박자를 쓴다.
import { audio } from './audio.js';
import { detectBeats } from './beats.js';

const pick = a => a[Math.random() * a.length | 0];
const hz = m => 440 * 2 ** ((m - 69) / 12);
const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10];

let noiseBuf;
function noise(ctx, out, t, dur, vol, type, freq) {
  if (!noiseBuf) { noiseBuf = new AudioBuffer({ length: 22050, sampleRate: 44100 }); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; f.type = type; f.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 0.2); s.stop(t + dur);
}
function voice(ctx, out, t, f0, f1, dur, vol, type, cut) {
  const o = ctx.createOscillator(), g = ctx.createGain(); let n = o;
  o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.5);
  if (cut) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; o.connect(f); n = f; }
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  n.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
}

export class Song {
  constructor() {
    this.base = 100 + (Math.random() * 25 | 0); this.root = 45 + (Math.random() * 8 | 0);
    this.minor = Math.random() < 0.4; this.scale = this.minor ? MINOR : MAJOR;
    this.chords = pick(this.minor ? [[0, 5, 2, 6], [0, 3, 5, 6], [0, 6, 5, 6]] : [[0, 4, 5, 3], [5, 3, 0, 4], [0, 5, 3, 4], [3, 4, 0, 5]]);
    this.kick = pick(['x...x...x...x...', 'x...x...x...x.x.', 'x...x..xx...x...']);
    this.hat = pick(['..x...x...x...x.', 'x.x.x.x.x.x.x.x.', 'x.xxx.x.x.xxx.x.']);
    this.bass = pick(['x..x..x.x..x..x.', '..x...x...x...x.', 'x.x...x.x.x...x.']);
    this.arp = pick([[0, 1, 2, 1], [0, 2, 1, 2], [2, 1, 0, 1], [0, 1, 2, 3]]);
    this.wave = pick(['square', 'triangle', 'sawtooth']);
    let n = 4; // 2마디 멜로디
    this.lead = Array.from({ length: 16 }, (_, i) => { n = Math.max(0, Math.min(9, n + pick([-2, -1, -1, 1, 1, 2]))); return Math.random() < (i % 2 ? 0.35 : 0.75) ? n : -1; });
    this.title = pick(['구름 위', '빨랫줄', '노을 진', '달리는', '주름진', '해진', '새벽', '우주']) + ' ' + pick(['세탁소', '디스코', '산책', '뒷주머니', '밑단', '계단', '행진곡', '블루스']);
  }
  note(deg, oct = 0) { const i = ((deg % 7) + 7) % 7; return this.root + this.scale[i] + 12 * (Math.floor(deg / 7) + oct); }
  bpm(height) { return Math.min(140, this.base + Math.min(24, height / 12)); }
  chord(step) { return this.chords[(step >> 4) % 4]; }
  play(ctx, out, step, t, spb, level) {
    const i = step % 16, c = this.chord(step), s = spb / 4;
    if (this.kick[i] === 'x') voice(ctx, out, t, 150, 42, 0.26, 0.85, 'sine');
    if (level > 0 && (i === 4 || i === 12)) { noise(ctx, out, t, 0.16, 0.4, 'bandpass', 1900); voice(ctx, out, t, 210, 140, 0.1, 0.2, 'triangle'); }
    if (level > 0 && this.hat[i] === 'x') noise(ctx, out, t, i % 4 === 2 ? 0.1 : 0.04, 0.17, 'highpass', 7500);
    if (this.bass[i] === 'x') voice(ctx, out, t, hz(this.note(c, -1)), hz(this.note(c, -1)), s * 1.8, 0.4, 'sawtooth', 420);
    if (i === 0) for (const d of [0, 2, 4]) voice(ctx, out, t, hz(this.note(c + d, 1)), hz(this.note(c + d, 1)), spb * 3.8, 0.055, 'triangle');
    if (level > 1 && (i % 2 === 0 || level > 3)) { const a = [0, 2, 4, 7][this.arp[(level > 3 ? i : i / 2) % 4]], f = hz(this.note(c + a, 2)); voice(ctx, out, t, f, f, s * 1.7, 0.07, 'square', 2400); }
    if (level > 2 && i % 2 === 0) { const n = this.lead[(step >> 1) % 16]; if (n >= 0) { const f = hz(this.note(c + [0, 2, 4, 5, 7, 9, 11, 12, 14, 16][n], 2)); voice(ctx, out, t, f, f, s * 2.6, 0.1, this.wave, 2600); } }
  }
}

const LOOK = 0.16;
let mode = 'random', track = null, song = null, bus = null, filter = null, src = null, origin = 0;
let segs = [], step = 0, stepT = 0, tickBeat = 0, height = 0, flying = false, wantsPop = () => false;
export const onPop = f => { wantsPop = f; };
export const current = () => mode === 'file' && track ? { title: track.name, bpm: track.bpm } : song && { title: song.title, bpm: song.bpm(0) };
export const getMode = () => mode;
export const hasTrack = () => !!track;
export function setMode(m) { mode = m; }

export async function loadFile(file) {
  if (file.size > 60e6) throw new Error('60MB보다 작은 파일을 골라 주세요.');
  let buffer;
  try { buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await file.arrayBuffer()); }
  catch { throw new Error('이 파일은 재생할 수 없어요. MP3, WAV, M4A 파일을 골라 주세요.'); }
  if (buffer.duration < 10 || buffer.duration > 900) throw new Error('10초에서 15분 사이의 음악을 골라 주세요.');
  await new Promise(r => setTimeout(r, 30)); // 안내 문구가 먼저 그려지게
  const found = detectBeats(Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i)), buffer.sampleRate);
  if (!found) throw new Error('이 파일에서 비트를 찾지 못했어요.');
  return { ...found, buffer, name: file.name.replace(/\.[^.]+$/, '') };
}
export function setTrack(t) { track = t; mode = 'file'; }

const trackBeat = n => { const B = track.beats.length; return Math.floor(n / B) * track.buffer.duration + track.beats[((n % B) + B) % B]; };
const usingFile = () => !!src;

function stop() {
  if (!bus) return;
  const g = bus, s = src, t = audio.ctx.currentTime;
  g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.03);
  setTimeout(() => { try { s?.stop(); } catch { /* 이미 멈춤 */ } g.disconnect(); }, 250);
  bus = src = null;
}
export function start() {
  stop(); song = new Song(); height = 0; flying = false;
  const { ctx, out } = audio; if (!ctx) return;
  bus = ctx.createGain(); filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 18000;
  bus.gain.value = 0.55; filter.connect(bus).connect(out);
  origin = ctx.currentTime + 0.15; step = tickBeat = 0; stepT = origin; segs = [];
  if (mode === 'file' && track) { src = ctx.createBufferSource(); src.buffer = track.buffer; src.loop = true; src.connect(filter); src.start(origin); }
  schedule();
}
function pop(t, n) {
  if (!wantsPop()) return;
  if (usingFile()) return voice(audio.ctx, bus, t, 950, 420, 0.09, 0.3, 'sine');
  const f = hz(song.note(song.chord(n * 4) + [0, 2, 4, 7][n % 4], 3)); voice(audio.ctx, bus, t, f, f, 0.32, 0.2, 'sine');
}
function schedule() {
  const { ctx } = audio; if (!bus || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  if (usingFile()) {
    for (let t; (t = origin + trackBeat(tickBeat)) < now + LOOK; tickBeat++) if (t >= now) pop(t, tickBeat);
    return;
  }
  while (stepT < now + LOOK) {
    if (step % 16 === 0) { segs.push({ n: step / 4, t: stepT, spb: 60 / song.bpm(height) }); if (segs.length > 4) segs.shift(); }
    const { spb } = segs[segs.length - 1], level = flying ? 4 : height < 12 ? 0 : height < 35 ? 1 : height < 75 ? 2 : 3;
    if (stepT >= now) { song.play(ctx, filter, step, stepT, spb, level); if (step % 4 === 0) pop(stepT, step / 4); }
    stepT += spb / 4; step++;
  }
}
setInterval(schedule, 25);
document.addEventListener('visibilitychange', () => { if (audio.ctx) document.hidden ? audio.ctx.suspend() : audio.ctx.resume(); });

// 지금 귀에 들리는 박자. 소리가 돌고 있지 않으면 null
export function heardBeat() {
  const { ctx } = audio; if (!bus || ctx.state !== 'running') return null;
  const now = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  if (usingFile()) {
    const t = now - origin, D = track.buffer.duration, B = track.beats.length, loop = Math.floor(t / D), x = t - loop * D;
    let a = -1, z = B; while (z - a > 1) { const m = (a + z) >> 1; if (track.beats[m] <= x) a = m; else z = m; }
    const n = loop * B + a, t0 = trackBeat(n), t1 = trackBeat(n + 1); return n + (t - t0) / (t1 - t0);
  }
  if (!segs.length) return null;
  let s = segs[0]; for (const q of segs) if (q.t <= now) s = q;
  return s.n + (now - s.t) / s.spb;
}
export const bps = () => (mode === 'file' && track ? track.bpm : song ? song.bpm(height) : 110) / 60;
export function mood(h, fly) { height = h; flying = fly; }
export function muffle() { // 떨어지면 물속처럼 먹먹하게
  if (!bus) return; const t = audio.ctx.currentTime;
  filter.frequency.setTargetAtTime(420, t, 0.25); bus.gain.setTargetAtTime(0.3, t, 0.4);
}
