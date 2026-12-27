// 효과음은 전부 Web Audio로 합성한다.
let ctx, out, muted = false;
export const audio = { get ctx() { return ctx; }, get out() { return out; } };
export function unlock() {
  try {
    if (!ctx) { ctx = new AudioContext(); out = ctx.createGain(); out.gain.value = muted ? 0 : 0.5; const c = ctx.createDynamicsCompressor(); out.connect(c).connect(ctx.destination); }
    ctx.resume();
  } catch { ctx = null; }
}
export function toggle() { muted = !muted; if (out) out.gain.value = muted ? 0 : 0.5; return muted; }
function tone(f0, f1, dur, vol, type = 'sine', at = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur);
}
function noise(dur, vol, freq) {
  if (!ctx) return;
  const b = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = b; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol;
  s.connect(f).connect(g).connect(out); s.start();
}
export const jump = () => { tone(240, 620, 0.17, 0.25, 'triangle'); noise(0.12, 0.2, 2400); };
export const land = v => { const k = Math.min(1, Math.max(0.2, v)); tone(150, 60, 0.13, 0.4 * k); noise(0.09, 0.3 * k, 900); };
export const step = () => noise(0.05, 0.13, 1500);
export const thud = v => { if (v > 0.05) tone(95, 42, 0.2, 0.6 * v); };
export const hit = () => { tone(320, 70, 0.32, 0.4, 'square'); noise(0.2, 0.6, 1800); };
export const fall = () => tone(620, 90, 0.95, 0.28, 'triangle');
export const milestone = () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.22, 0.2, 'triangle', i * 0.09));
export const rainbow = () => [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568, 1760, 2093].forEach((f, i) => tone(f, f * 1.01, 0.42, 0.17, 'triangle', i * 0.13));
export const coin = () => { tone(988, 990, 0.07, 0.16, 'square'); tone(1319, 1321, 0.26, 0.16, 'square', 0.07); };
// 통나무가 구르며 '두르르' 바닥을 치는 소리
export const knock = v => { if (v > 0.03) { const f = 150 + Math.random() * 60; tone(f, f * 0.55, 0.09, 0.95 * v, 'triangle'); noise(0.05, 0.5 * v, 700); } };
let rum;
export function rumble(v) { // 구르는 동안 이어지는 낮은 울림
  if (!ctx || (!rum && v <= 0)) return;
  if (!rum) {
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0); let x = 0;
    for (let i = 0; i < d.length; i++) { x = x * 0.985 + (Math.random() * 2 - 1) * 0.12; d[i] = x; }
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(); rum = ctx.createGain(); rum.gain.value = 0;
    s.buffer = b; s.loop = true; f.type = 'lowpass'; f.frequency.value = 260; s.connect(f).connect(rum).connect(out); s.start();
  }
  rum.gain.setTargetAtTime(v * 0.9, ctx.currentTime, 0.08);
}
export const rescue = () => { tone(210, 85, 0.42, 0.4, 'triangle'); tone(170, 980, 0.5, 0.35, 'triangle', 0.42); noise(0.12, 0.3, 1200); };
