// 음악 파일에서 박자 위치를 찾는다. 분석은 전부 이 브라우저 안에서 한다.
const FPS = 100, MIN_BPM = 75, MAX_BPM = 150;

// 저·중·고역 에너지가 갑자기 커지는 순간을 100fps 곡선으로 만든다
function onsets(channels, rate) {
  const hop = rate / FPS, n = Math.floor(channels[0].length / hop), env = new Float32Array(n);
  const kl = 1 - Math.exp(-2 * Math.PI * 150 / rate), km = 1 - Math.exp(-2 * Math.PI * 2500 / rate);
  let lo = 0, mid = 0, i = 0;
  const E = [new Float32Array(n), new Float32Array(n), new Float32Array(n)], a = channels[0], b = channels[1] || a;
  for (let f = 0; f < n; f++) {
    const end = Math.floor((f + 1) * hop); let e0 = 0, e1 = 0, e2 = 0;
    for (; i < end; i++) {
      const x = (a[i] + b[i]) * 0.5; lo += (x - lo) * kl; mid += (x - mid) * km;
      const m = mid - lo, h = x - mid; e0 += lo * lo; e1 += m * m; e2 += h * h;
    }
    E[0][f] = e0; E[1][f] = e1; E[2][f] = e2;
  }
  for (const [e, w] of [[E[0], 1.4], [E[1], 1], [E[2], 0.8]]) {
    let mean = 0; for (const v of e) mean += v / n;
    if (mean <= 0) continue;
    let prev = Math.log(0.05 + e[0] / mean);
    for (let f = 1; f < n; f++) { const v = Math.log(0.05 + e[f] / mean); if (v > prev) env[f] += (v - prev) * w; prev = v; }
  }
  // 주변 평균을 빼고 살짝 부드럽게
  const out = new Float32Array(n), W = 40; let sum = 0;
  for (let f = 0; f < Math.min(W, n); f++) sum += env[f];
  for (let f = 0; f < n; f++) {
    if (f + W < n) sum += env[f + W]; if (f - W - 1 >= 0) sum -= env[f - W - 1];
    out[f] = 0.25 * (env[f - 1] || 0) + 0.5 * env[f] + 0.25 * (env[f + 1] || 0) - sum / (2 * W + 1);
  }
  let v = 0; for (const x of out) v += x * x / n;
  const sd = Math.sqrt(v); if (!(sd > 1e-6)) return null;
  return out.map(x => Math.max(0, x / sd));
}

export function detectBeats(channels, rate) {
  const env = onsets(channels, rate), dur = channels[0].length / rate;
  if (!env) return null;
  const n = env.length, maxLag = Math.min(n - 1, Math.ceil(FPS * 60 / MIN_BPM * 8) + 2), ac = new Float32Array(maxLag + 1);
  let avg = 0; for (const x of env) avg += x / n;
  for (let l = 1; l <= maxLag; l++) { let s = 0; for (let f = l; f < n; f++) s += (env[f] - avg) * (env[f - l] - avg); ac[l] = s / (n - l); }
  const at = l => { const i = Math.floor(l); return i + 1 > maxLag ? 0 : ac[i] + (ac[i + 1] - ac[i]) * (l - i); };
  let bpm = 0, top = -Infinity;
  for (let b = MIN_BPM; b <= MAX_BPM; b += 0.1) {
    const l = FPS * 60 / b, s = (0.7 * at(l / 2) + at(l) + at(2 * l) + at(4 * l) + at(8 * l)) * Math.exp(-0.5 * (Math.log2(b / 115) / 0.7) ** 2);
    if (s > top) { top = s; bpm = b; }
  }
  // 동적 계획법: 강한 소리에 붙으면서 간격이 일정한 박자열을 고른다
  const T = FPS * 60 / bpm, C = new Float32Array(n), from = new Int32Array(n).fill(-1), a = Math.round(T * 0.5), z = Math.round(T * 2);
  const pen = Float32Array.from({ length: z + 1 }, (_, d) => d ? 100 * Math.log(d / T) ** 2 : 0);
  for (let f = 0; f < n; f++) {
    let best = 0, p = -1;
    for (let d = a; d <= z && d <= f; d++) { const s = C[f - d] - pen[d]; if (s > best) { best = s; p = f - d; } }
    C[f] = env[f] + best; from[f] = p;
  }
  let f = n - 1; for (let k = Math.max(0, n - Math.ceil(T * 1.5)); k < n; k++) if (C[k] > C[f]) f = k;
  const beats = []; for (; f >= 0; f = from[f]) beats.push(f / FPS);
  beats.reverse();
  // 전주와 끝부분도 같은 간격으로 채워 반복 재생해도 박자가 비지 않게 한다
  const P = 60 / bpm;
  while (beats[0] - P > 0) beats.unshift(beats[0] - P);
  while (beats[beats.length - 1] + P * 1.5 < dur) beats.push(beats[beats.length - 1] + P);
  return { bpm, beats };
}
