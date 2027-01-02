import test from "node:test";
import assert from "node:assert/strict";
import { band, denoise, fft, findHum, limit, master, measure, readWav, rng, sampleAudio, writeWav } from "../soundbench/engine.mjs";

const tone = (freq, level, seconds, rate = 48000, phase = 0) => Float32Array.from({ length: seconds * rate }, (_, i) => level * Math.sin((2 * Math.PI * freq * i) / rate + phase));
const db = (d) => 10 ** (d / 20);
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);
const power = (x, from, to) => { let s = 0; for (let i = from; i < to; i++) s += x[i] ** 2; return s / (to - from); };

test("loudness meets the EBU Tech 3341 steady tone cases at several sample rates", () => {
  for (const rate of [44100, 48000, 96000]) for (const level of [-23, -33]) {
    const x = tone(1000, db(level), 20, rate);
    near(measure({ rate, channels: [x, x] }).integrated, level, 0.1);
  }
});
test("quiet passages are gated out (Tech 3341 case 3)", () => {
  const x = Float32Array.from([...tone(1000, db(-36), 10), ...tone(1000, db(-23), 60), ...tone(1000, db(-36), 10)]);
  near(measure({ rate: 48000, channels: [x, x] }).integrated, -23, 0.1);
});
test("loudness range meets Tech 3342 case 1", () => {
  const x = Float32Array.from([...tone(1000, db(-20), 20), ...tone(1000, db(-30), 20)]);
  near(measure({ rate: 48000, channels: [x, x] }).loudnessRange, 10, 1);
});
test("finds the peak between samples", () => {
  const m = measure({ rate: 48000, channels: [tone(12000, 0.5, 1, 48000, Math.PI / 4)] });
  near(m.samplePeak, -9.03, 0.05);
  near(m.truePeak, -6.02, 0.3);
});
test("WAV files survive a round trip", () => {
  const a = { rate: 44100, channels: [tone(440, 0.8, 1, 44100), tone(330, 0.3, 1, 44100)] };
  for (const bits of [16, 24]) {
    const b = readWav(writeWav(a, bits));
    assert.deepEqual([b.rate, b.bits, b.channels.length, b.channels[0].length], [44100, bits, 2, 44100]);
    let worst = 0;
    for (let i = 0; i < 44100; i++) worst = Math.max(worst, Math.abs(a.channels[1][i] - b.channels[1][i]));
    assert.ok(worst < (bits === 16 ? 2 / 32768 : 1 / 8388608));
  }
  assert.throws(() => readWav(new Uint8Array(50)), /not a WAV/);
});
test("the transform undoes itself", () => {
  const r = rng(3), re = Float64Array.from({ length: 1024 }, () => r() - 0.5), im = new Float64Array(1024), was = re.slice();
  fft(re, im); fft(re, im, true);
  assert.ok(re.every((v, i) => Math.abs(v - was[i]) < 1e-12));
});
test("a bell band has the gain it promises", () => {
  const [b0, b1, b2, a1, a2] = band(48000, { type: "bell", freq: 1000, db: 6, q: 1 });
  const w = (2 * Math.PI * 1000) / 48000, mag = (x, y, z) => Math.hypot(x + y * Math.cos(w) + z * Math.cos(2 * w), y * Math.sin(w) + z * Math.sin(2 * w));
  near(20 * Math.log10(mag(b0, b1, b2) / mag(1, a1, a2)), 6, 1e-6);
  assert.throws(() => band(48000, { type: "bell", freq: 30000 }), /outside/);
});
test("the limiter holds peaks between samples under the ceiling", () => {
  const r = rng(5), x = Float32Array.from({ length: 48000 }, (_, i) => (r() * 2 - 1) * (i % 9000 < 300 ? 1.8 : 0.2));
  const y = limit({ rate: 48000, channels: [x] }, -1);
  assert.ok(measure({ rate: 48000, channels: y.channels }).truePeak <= -0.99);
  assert.ok(y.reduction > 3);
  const calm = { rate: 48000, channels: [tone(440, 0.3, 1)] };
  assert.deepEqual(limit(calm, -1).channels, calm.channels);
});
test("noise drops a lot while the tone stays", () => {
  const rate = 44100, r = rng(9), n = rate * 4, x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = (r() * 2 - 1) * 0.01 + (i > rate && i < 2 * rate ? 0.3 * Math.sin((2 * Math.PI * 500 * i) / rate) : 0);
  const y = denoise({ rate, channels: [x] }, 18).channels[0];
  const cut = 10 * Math.log10(power(x, 3 * rate, 3.8 * rate) / power(y, 3 * rate, 3.8 * rate));
  assert.ok(cut > 12, `only ${cut} dB`);
  near(10 * Math.log10(power(y, 1.2 * rate, 1.8 * rate) / power(x, 1.2 * rate, 1.8 * rate)), 0, 0.3);
});
test("finds 50 and 60 Hz hum, and none in clean music", () => {
  for (const base of [50, 60]) { const t = tone(base, 0.05, 4), u = tone(base * 2, 0.03, 4); const r = rng(2); assert.equal(findHum({ rate: 48000, channels: [t.map((v, i) => v + u[i] + (r() - 0.5) * 0.002)] })?.base, base); }
  assert.equal(findHum(sampleAudio({ hum: 0 })), null);
});
test("mastering lands on target, under the ceiling", () => {
  for (const lufs of [-14, -23]) {
    const r = master(sampleAudio(), { lufs, peak: -1, noise: 12, hum: true });
    near(r.after.integrated, lufs, 0.2);
    assert.ok(r.after.truePeak <= -0.95, String(r.after.truePeak));
  }
});
test("silence, broken samples and bad settings get a clear answer", () => {
  assert.throws(() => master({ rate: 44100, channels: [new Float32Array(44100)] }), /too quiet/);
  assert.throws(() => measure({ rate: 44100, channels: [Float32Array.of(NaN)] }), /broken/);
  assert.throws(() => master(sampleAudio(), { lufs: 3 }), /target/);
});
