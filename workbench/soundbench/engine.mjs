// soundbench: measure and master audio. Loudness follows ITU-R BS.1770 with
// both gates; peaks are measured between samples, where players really clip.
// Audio is { rate, channels: [Float32Array, ...] }.

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const db = (x) => 20 * Math.log10(x);
const gain = (d) => 10 ** (d / 20);

// ---------- WAV ----------

export function readWav(buf) {
  const v = new DataView(buf.buffer ?? buf, buf.byteOffset ?? 0, buf.byteLength);
  const tag = (i) => (i + 4 <= v.byteLength ? String.fromCharCode(v.getUint8(i), v.getUint8(i + 1), v.getUint8(i + 2), v.getUint8(i + 3)) : "");
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("This is not a WAV file");
  let fmt = null;
  for (let i = 12; i + 8 <= v.byteLength;) {
    const id = tag(i), size = v.getUint32(i + 4, true), at = i + 8;
    if (id === "fmt ") {
      fmt = { code: v.getUint16(at, true), channels: v.getUint16(at + 2, true), rate: v.getUint32(at + 4, true), bits: v.getUint16(at + 14, true) };
      if (fmt.code === 0xfffe && size >= 40) fmt.code = v.getUint16(at + 24, true);
    } else if (id === "data") {
      if (!fmt) throw new Error("The WAV file has no format section before its sound");
      const { code, channels, rate, bits } = fmt, w = bits / 8;
      const ok = (code === 1 && [8, 16, 24, 32].includes(bits)) || (code === 3 && [32, 64].includes(bits));
      if (!ok || !channels || !rate) throw new Error(`This WAV uses a format soundbench cannot read (code ${code}, ${bits} bit)`);
      const n = Math.floor(Math.min(size, v.byteLength - at) / (w * channels));
      const out = Array.from({ length: channels }, () => new Float32Array(n));
      for (let s = 0, p = at; s < n; s++) for (let c = 0; c < channels; c++, p += w) {
        out[c][s] = code === 3 ? (bits === 32 ? v.getFloat32(p, true) : v.getFloat64(p, true))
          : bits === 8 ? (v.getUint8(p) - 128) / 128 : bits === 16 ? v.getInt16(p, true) / 32768
          : bits === 24 ? ((v.getInt8(p + 2) << 16) | v.getUint16(p, true)) / 8388608 : v.getInt32(p, true) / 2147483648;
      }
      return { rate, channels: out, bits };
    }
    i = at + size + (size & 1);
  }
  throw new Error("The WAV file has no sound in it");
}

/** 24-bit by default. 16-bit output is dithered so quiet parts do not distort. */
export function writeWav({ rate, channels }, bits = 24) {
  if (![16, 24].includes(bits)) throw new Error("bits must be 16 or 24");
  const n = channels[0].length, ch = channels.length, w = bits / 8, size = n * ch * w;
  const out = new Uint8Array(44 + size + (size & 1)), v = new DataView(out.buffer), random = rng(1);
  const tag = (i, s) => [...s].forEach((c, j) => v.setUint8(i + j, c.charCodeAt(0)));
  tag(0, "RIFF"); v.setUint32(4, out.length - 8, true); tag(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * ch * w, true); v.setUint16(32, ch * w, true); v.setUint16(34, bits, true); tag(36, "data"); v.setUint32(40, size, true);
  const full = 2 ** (bits - 1);
  for (let s = 0, p = 44; s < n; s++) for (let c = 0; c < ch; c++, p += w) {
    const x = channels[c][s] * full + (bits === 16 ? random() - random() : 0);
    const q = Math.max(-full, Math.min(full - 1, Math.round(x)));
    v.setInt16(p, bits === 16 ? q : (q << 16) >> 16, true);
    if (bits === 24) v.setInt8(p + 2, q >> 16);
  }
  return out;
}

// ---------- filters ----------

function biquad(x, [b0, b1, b2, a1, a2]) {
  const y = new Float32Array(x.length);
  let z1 = 0, z2 = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i], o = b0 * v + z1; z1 = b1 * v - a1 * o + z2; z2 = b2 * v - a2 * o; y[i] = o; }
  return y;
}
/** Equaliser bands: low shelf, bell, high shelf, low cut and notch. */
export function band(rate, { type, freq, db: d = 0, q = 0.707 }) {
  if (!(freq > 0 && freq < rate / 2)) throw new Error(`The band at ${freq} Hz is outside what ${rate} Hz audio can hold`);
  if (!(q > 0)) throw new Error("A band's q must be above zero");
  const A = 10 ** (d / 40), w = (2 * Math.PI * freq) / rate, c = Math.cos(w), al = Math.sin(w) / (2 * q), r = 2 * Math.sqrt(A) * al;
  let b, a;
  if (type === "bell") { b = [1 + al * A, -2 * c, 1 - al * A]; a = [1 + al / A, -2 * c, 1 - al / A]; }
  else if (type === "notch") { b = [1, -2 * c, 1]; a = [1 + al, -2 * c, 1 - al]; }
  else if (type === "lowcut") { b = [(1 + c) / 2, -1 - c, (1 + c) / 2]; a = [1 + al, -2 * c, 1 - al]; }
  else if (type === "lowshelf") { b = [A * (A + 1 - (A - 1) * c + r), 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - r)]; a = [A + 1 + (A - 1) * c + r, -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - r]; }
  else if (type === "highshelf") { b = [A * (A + 1 + (A - 1) * c + r), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - r)]; a = [A + 1 - (A - 1) * c + r, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - r]; }
  else throw new Error(`Unknown band type "${type}"`);
  return [b[0] / a[0], b[1] / a[0], b[2] / a[0], a[1] / a[0], a[2] / a[0]];
}

// ---------- measurement ----------

/** The two K-weighting filters, worked out for any sample rate. */
function kWeight(rate) {
  const K1 = Math.tan((Math.PI * 1681.974450955533) / rate), Vh = gain(3.999843853973347), Vb = Vh ** 0.4996667741545416, Q1 = 0.7071752369554196;
  const d1 = 1 + K1 / Q1 + K1 * K1;
  const K2 = Math.tan((Math.PI * 38.13547087602444) / rate), Q2 = 0.5003270373238773, d2 = 1 + K2 / Q2 + K2 * K2;
  return [
    [(Vh + (Vb * K1) / Q1 + K1 * K1) / d1, (2 * (K1 * K1 - Vh)) / d1, (Vh - (Vb * K1) / Q1 + K1 * K1) / d1, (2 * (K1 * K1 - 1)) / d1, (1 - K1 / Q1 + K1 * K1) / d1],
    [1, -2, 1, (2 * (K2 * K2 - 1)) / d2, (1 - K2 / Q2 + K2 * K2) / d2],
  ];
}
const lufs = (p) => -0.691 + 10 * Math.log10(p);

/** Power in overlapping windows, all channels together. */
function windows(channels, rate, seconds, hopSeconds) {
  const n = channels[0].length, hop = Math.round(rate * hopSeconds), size = Math.round(rate * seconds), out = [];
  // 5.1 order is L R C LFE Ls Rs: the LFE is left out and the surrounds count for more.
  const weight = (c) => (channels.length === 6 ? [1, 1, 1, 0, 1.41, 1.41][c] : 1);
  const sums = channels.map((x) => { const s = new Float64Array(n + 1); for (let i = 0; i < n; i++) s[i + 1] = s[i] + x[i] * x[i]; return s; });
  for (let i = 0; i + size <= n; i += hop) out.push(sums.reduce((t, s, c) => t + (weight(c) * (s[i + size] - s[i])) / size, 0));
  return out;
}
const avg = (x) => x.reduce((a, b) => a + b, 0) / x.length;

const OVER = 4, TAPS = 16;
const PHASES = Array.from({ length: OVER }, (_, p) => {
  const h = Array.from({ length: TAPS }, (_, i) => { const t = i - TAPS / 2 + 1 - p / OVER; const s = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t); return s * (0.5 + 0.5 * Math.cos((Math.PI * t) / (TAPS / 2))); });
  const sum = h.reduce((a, b) => a + b, 0);
  return h.map((x) => x / sum);
});
/** Highest level near each sample, including the curve between samples. */
function peaks(channels) {
  const n = channels[0].length, out = new Float32Array(n);
  for (const x of channels) for (let i = 0; i < n; i++) {
    let m = Math.abs(x[i]);
    for (let p = 1; p < OVER; p++) {
      const h = PHASES[p];
      let s = 0;
      for (let j = 0; j < TAPS; j++) { const k = i + j - TAPS / 2 + 1; if (k >= 0 && k < n) s += h[j] * x[k]; }
      s = Math.abs(s);
      if (s > m) m = s;
    }
    if (m > out[i]) out[i] = m;
  }
  return out;
}
const maxOf = (x) => { let m = 0; for (const v of x) if (v > m) m = v; return m; };

export function measure({ rate, channels }) {
  if (!channels?.length || !channels[0].length) throw new Error("There is no sound to measure");
  if (!(rate >= 8000 && rate <= 384000)) throw new Error("The sample rate must be from 8,000 to 384,000 Hz");
  for (const c of channels) for (let i = 0; i < c.length; i++) if (!Number.isFinite(c[i])) throw new Error("The sound contains broken samples");
  const k = kWeight(rate), weighted = channels.map((c) => biquad(biquad(c, k[0]), k[1]));
  const blocks = windows(weighted, rate, 0.4, 0.1), loud = blocks.filter((p) => lufs(p) > -70);
  let integrated = null;
  if (loud.length) { const gate = lufs(avg(loud)) - 10; integrated = lufs(avg(loud.filter((p) => lufs(p) > gate))); }
  const short = windows(weighted, rate, 3, 0.1).filter((p) => lufs(p) > -70);
  let rangeLu = null;
  if (short.length > 1) { const gate = lufs(avg(short)) - 20, s = short.map(lufs).filter((l) => l > gate).sort((a, b) => a - b), at = (q) => s[Math.round((s.length - 1) * q)]; rangeLu = at(0.95) - at(0.1); }
  const sample = Math.max(...channels.map((c) => { let m = 0; for (const v of c) m = Math.max(m, Math.abs(v)); return m; }));
  let clipped = 0;
  for (const c of channels) for (let i = 1, run = 1; i < c.length; i++) { run = Math.abs(c[i]) >= 0.999 && c[i] === c[i - 1] ? run + 1 : 1; if (run === 3) clipped++; }
  const finite = (x) => (x > 0 ? db(x) : null);
  return { seconds: channels[0].length / rate, integrated, loudnessRange: rangeLu, truePeak: finite(maxOf(peaks(channels))), samplePeak: finite(sample), clippedRuns: clipped, momentaryMax: blocks.length && Math.max(...blocks) > 0 ? lufs(Math.max(...blocks)) : null };
}

// ---------- spectrum ----------

export function fft(re, im, inverse = false) {
  const n = re.length;
  if (n & (n - 1)) throw new Error("The length must be a power of two");
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len, half = len / 2;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(ang * k), s = Math.sin(ang * k);
      for (let i = k; i < n; i += len) { const j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));

/** Levels in dB by time and pitch, for drawing. Rows run from low to high, evenly by octave. */
export function spectrogram({ rate, channels }, { columns = 400, rows = 120, size = 2048, low = 40 } = {}) {
  const n = channels[0].length, win = hann(size), high = Math.min(20000, rate / 2), out = [];
  for (let c = 0; c < columns; c++) {
    const at = Math.round((c / Math.max(1, columns - 1)) * Math.max(0, n - size)), re = new Float64Array(size), im = new Float64Array(size);
    for (let i = 0; i < size && at + i < n; i++) re[i] = (channels.reduce((s, x) => s + x[at + i], 0) / channels.length) * win[i];
    fft(re, im);
    const col = new Float32Array(rows);
    for (let r = 0; r < rows; r++) {
      const a = Math.floor((low * (high / low) ** (r / rows) * size) / rate), b = Math.max(a + 1, Math.ceil((low * (high / low) ** ((r + 1) / rows) * size) / rate));
      let m = 0;
      for (let k = a; k < b && k <= size / 2; k++) m = Math.max(m, re[k] ** 2 + im[k] ** 2);
      col[r] = 10 * Math.log10((m * 16) / size ** 2 + 1e-14);
    }
    out.push(col);
  }
  return out;
}

/** Mains hum: 50 or 60 Hz and its multiples standing clear of their surroundings. */
export function findHum({ rate, channels }) {
  const size = 2 ** Math.floor(Math.log2(Math.min(channels[0].length, rate * 2)));
  if (size < rate / 4) return null;
  const win = hann(size), power = new Float64Array(size / 2);
  for (let at = 0; at + size <= channels[0].length; at += size) {
    const re = new Float64Array(size), im = new Float64Array(size);
    for (let i = 0; i < size; i++) re[i] = channels[0][at + i] * win[i];
    fft(re, im);
    for (let k = 0; k < size / 2; k++) power[k] += re[k] ** 2 + im[k] ** 2;
  }
  const test = (base) => [1, 2, 3, 4].filter((h) => {
    const k = Math.round((base * h * size) / rate), peak = Math.max(power[k - 1], power[k], power[k + 1]);
    const near = [];
    for (let d = Math.ceil((4 * size) / rate); d <= Math.ceil((9 * size) / rate); d++) near.push(power[Math.max(1, k - d)], power[k + d]);
    near.sort((a, b) => a - b);
    return peak > 60 * near[near.length >> 1] && peak > 1e-9 * size ** 2;
  }).map((h) => base * h);
  const [a, b] = [test(50), test(60)], best = a.length >= b.length ? a : b;
  return best.length >= 2 ? { base: best === a ? 50 : 60, found: best } : null;
}

/**
 * Lower steady background noise. The noise is learned from the quietest tenth
 * of the recording at each pitch, so no silent sample has to be picked.
 */
export function denoise({ rate, channels }, amount = 12) {
  if (!(amount >= 0 && amount <= 40)) throw new Error("Noise reduction must be from 0 to 40 dB");
  if (!amount) return { rate, channels };
  const size = 2048, hop = size / 4, win = hann(size).map(Math.sqrt), floor = gain(-amount), half = size / 2;
  return { rate, channels: channels.map((x) => {
    const frames = Math.ceil((x.length + size) / hop), specs = [];
    for (let f = 0; f < frames; f++) {
      const at = f * hop - size + hop, re = new Float64Array(size), im = new Float64Array(size);
      for (let i = 0; i < size; i++) if (at + i >= 0 && at + i < x.length) re[i] = x[at + i] * win[i];
      fft(re, im);
      specs.push([re.slice(0, half + 1), im.slice(0, half + 1)]);
    }
    const whole = specs.filter((_, f) => f >= 3 && f * hop + hop <= x.length), used = whole.length ? whole : specs;
    // In steady noise, a tenth of frames fall below 0.105 of the mean power, so this recovers the mean.
    const noise = Float64Array.from({ length: half + 1 }, (_, k) => { const p = used.map(([r, i]) => r[k] ** 2 + i[k] ** 2).sort((a, b) => a - b); return p[Math.floor(p.length * 0.1)] / 0.105; });
    const out = new Float64Array(x.length);
    let prev = new Float64Array(half + 1).fill(floor);
    for (let f = 0; f < frames; f++) {
      const [r, i] = specs[f], g = new Float64Array(half + 1);
      for (let k = 0; k <= half; k++) {
        const p = r[k] ** 2 + i[k] ** 2, want = p > 0 ? Math.max(floor, Math.min(1, 1 - (2.5 * noise[k]) / p)) : floor;
        g[k] = want > prev[k] ? 0.3 * prev[k] + 0.7 * want : 0.75 * prev[k] + 0.25 * want; // open quickly, close gently
      }
      prev = g;
      const re = new Float64Array(size), im = new Float64Array(size);
      for (let k = 0; k <= half; k++) {
        const s = (g[Math.max(0, k - 1)] + 2 * g[k] + g[Math.min(half, k + 1)]) / 4; // smooth across pitch: fewer watery tones
        re[k] = r[k] * s; im[k] = i[k] * s;
        if (k && k < half) { re[size - k] = re[k]; im[size - k] = -im[k]; }
      }
      fft(re, im, true);
      const at = f * hop - size + hop;
      for (let j = 0; j < size; j++) if (at + j >= 0 && at + j < x.length) out[at + j] += (re[j] * win[j]) / 2;
    }
    return Float32Array.from(out);
  }) };
}

/** Look-ahead limiter that holds the peaks between samples under the ceiling. */
export function limit({ rate, channels }, ceilingDb = -1, releaseMs = 80) {
  const n = channels[0].length, ceiling = gain(ceilingDb), ahead = Math.max(1, Math.round(rate * 0.004)), rel = Math.exp(-1 / ((rate * releaseMs) / 1000));
  let cur = { rate, channels };
  let most = 0;
  // Changing the gain can lift the curve between samples again, so check and repeat.
  for (let pass = 0; pass < 3; pass++) {
    const need = peaks(cur.channels);
    if (maxOf(need) <= ceiling) break;
    for (let i = 0; i < n; i++) need[i] = need[i] > ceiling ? (ceiling * 0.999) / need[i] : 1;
    // Lowest gain needed in the coming window, then released slowly, then averaged into a ramp.
    const low = new Float32Array(n), q = new Int32Array(n);
    let h = 0, t = 0;
    for (let i = 0; i < n + ahead; i++) {
      if (i < n) { while (t > h && need[q[t - 1]] >= need[i]) t--; q[t++] = i; }
      const at = i - ahead;
      if (at >= 0) { while (q[h] < at) h++; low[at] = need[q[h]]; }
    }
    let env = 1;
    for (let i = 0; i < n; i++) { env = low[i] < env ? low[i] : 1 - (1 - env) * rel; if (low[i] < env) env = low[i]; low[i] = env; }
    const g = new Float32Array(n);
    let sum = ahead + 1;
    for (let i = 0; i < n; i++) { sum += low[i] - (i - ahead - 1 >= 0 ? low[i - ahead - 1] : 1); g[i] = Math.min(1, sum / (ahead + 1)); most = Math.max(most, 1 - g[i]); }
    cur = { rate, channels: cur.channels.map((x) => x.map((v, i) => v * g[i])) };
  }
  const left = maxOf(peaks(cur.channels));
  if (left > ceiling) { const trim = ceiling / left; cur = { rate, channels: cur.channels.map((x) => x.map((v) => v * trim)) }; most = 1 - (1 - most) * trim; }
  return { ...cur, reduction: most ? -db(1 - most) : 0 };
}

export const targets = {
  streaming: { label: "Music streaming", lufs: -14, peak: -1 },
  podcast: { label: "Podcast", lufs: -16, peak: -1 },
  broadcast: { label: "European broadcast", lufs: -23, peak: -1 },
};

/** Clean, shape, then bring to a target loudness without passing the peak ceiling. */
export function master(audio, { lufs: target = -14, peak = -1, noise = 0, hum = false, bands = [] } = {}) {
  if (!(target >= -40 && target <= -6)) throw new Error("The loudness target must be from -40 to -6 LUFS");
  if (!(peak >= -12 && peak <= 0)) throw new Error("The peak ceiling must be from -12 to 0 dBTP");
  const before = measure(audio);
  if (before.integrated === null) throw new Error("The sound is too quiet or too short to measure, so it cannot be brought to a target");
  const steps = [];
  let a = { rate: audio.rate, channels: audio.channels };
  const through = (b) => { const c = band(a.rate, b); a = { rate: a.rate, channels: a.channels.map((x) => biquad(x, c)) }; };
  if (hum) {
    const h = findHum(a);
    if (h) { for (const freq of h.found) through({ type: "notch", freq, q: 12 }); steps.push(`Removed ${h.base} Hz hum at ${h.found.join(", ")} Hz`); } else steps.push("No mains hum found");
  }
  if (noise) { a = denoise(a, noise); steps.push(`Lowered steady noise by up to ${noise} dB`); }
  for (const b of bands) if (b.db || b.type === "notch" || b.type === "lowcut") { through(b); steps.push(`${b.type} at ${b.freq} Hz${b.db ? `, ${b.db > 0 ? "+" : ""}${b.db} dB` : ""}`); }
  const shaped = a;
  let boost = 0, result = null;
  // Limiting lowers loudness a little, so aim again until it lands.
  for (let i = 0; i < 6; i++) {
    const scaled = { rate: a.rate, channels: shaped.channels.map((x) => x.map((v) => v * gain(boost))) };
    const r = i ? limit(scaled, peak) : { ...scaled, reduction: 0 };
    const now = measure(r).integrated;
    if (now === null) throw new Error("Nothing was left after cleaning. Lower the noise reduction");
    if (i) result = r;
    const miss = target - now;
    if (i && Math.abs(miss) < 0.05) break;
    boost += miss;
    if (boost > 60) break;
  }
  const after = measure(result);
  const short = target - after.integrated;
  steps.push(`Changed the level by ${boost >= 0 ? "+" : ""}${boost.toFixed(1)} dB, limiter took up to ${result.reduction.toFixed(1)} dB`);
  const warnings = [];
  if (before.clippedRuns) warnings.push(`The original is already clipped in ${before.clippedRuns} place${before.clippedRuns > 1 ? "s" : ""}. Mastering cannot repair that.`);
  if (result.reduction > 6) warnings.push("The limiter is working hard. A lower loudness target will sound more natural.");
  if (Math.abs(short) > 0.5) warnings.push(`It stopped ${Math.abs(short).toFixed(1)} LU ${short > 0 ? "below" : "above"} the target.`);
  return { audio: { rate: a.rate, channels: result.channels }, before, after, steps, warnings };
}

/** A made-up recording for the demo: plucked notes with hiss and mains hum. */
export function sampleAudio({ rate = 44100, seconds = 8, hiss = 0.006, hum = 0.012 } = {}) {
  const n = Math.round(rate * seconds), left = new Float32Array(n), right = new Float32Array(n), random = rng(7);
  const notes = [220, 277.18, 329.63, 440, 329.63, 277.18, 246.94, 311.13];
  for (let k = 0; k * 0.5 + 0.5 < seconds - 0.8; k++) {
    const f = notes[k % notes.length], at = Math.round((0.5 + k * 0.5) * rate), pan = 0.35 + 0.3 * ((k % 3) / 2), level = 0.16 * (0.6 + 0.4 * ((k * 5) % 4) / 3);
    for (let i = 0; i < rate * 0.9 && at + i < n; i++) {
      const t = i / rate, e = Math.min(1, t * 200) * Math.exp(-4.5 * t) * level;
      const v = e * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.exp(-5 * t) * Math.sin(4 * Math.PI * f * t) + 0.3 * Math.exp(-9 * t) * Math.sin(6 * Math.PI * f * t));
      left[at + i] += v * (1 - pan) * 1.4; right[at + i] += v * pan * 1.4;
    }
  }
  for (let i = 0; i < n; i++) { const h = hum * (Math.sin((2 * Math.PI * 50 * i) / rate) + 0.5 * Math.sin((2 * Math.PI * 100 * i) / rate) + 0.3 * Math.sin((2 * Math.PI * 150 * i) / rate)); left[i] += h + (random() * 2 - 1) * hiss; right[i] += h + (random() * 2 - 1) * hiss; }
  return { rate, channels: [left, right] };
}
