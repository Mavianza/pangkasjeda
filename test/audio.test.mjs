import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readWav, encodeWav, detectQuiet, waveform, exampleWav, DEFAULTS } from '../src/audio.mjs';

function audio(rate, channels, frames, sample) {
  const frameBytes = channels * 2;
  const data = new Uint8Array(frames * frameBytes);
  const view = new DataView(data.buffer);
  for (let f = 0; f < frames; f++) {
    for (let c = 0; c < channels; c++) view.setInt16(f * frameBytes + c * 2, sample(f, c), true);
  }
  return { rate, channels, frames, frameBytes, data };
}

test('contoh mempunyai tiga potongan dan tepat 110720 frame hasil', () => {
  const wav = readWav(exampleWav());
  const result = detectQuiet(wav, DEFAULTS);
  assert.deepEqual(result.cuts.map(({ start, end }) => [start, end]), [
    [24320, 39680], [69120, 90880], [117120, 129280],
  ]);
  assert.equal(readWav(encodeWav(wav, result.cuts)).frames, 110720);
});

test('ekspor menyalin byte frame stereo yang dipertahankan tanpa resampling', () => {
  const original = audio(48000, 2, 65, (i, c) => (c ? -1 : 1) * i * 41);
  const cut = [{ start: 0, end: 4 }, { start: 10, end: 24 }, { start: 58, end: 65 }];
  const out = readWav(encodeWav(original, cut));
  assert.equal(out.channels, 2);
  assert.equal(out.rate, 48000);
  assert.equal(out.frames, 40);
  const expected = Buffer.concat([original.data.slice(16, 40), original.data.slice(96, 232)]);
  assert.deepEqual(Buffer.from(out.data), expected);
});

test('kanal kanan aktif cukup untuk melindungi stereo dari potongan', () => {
  const wav = audio(8000, 2, 12000, (f, channel) => channel === 1 ? 1400 : 0);
  assert.deepEqual(detectQuiet(wav, DEFAULTS), { cuts: [], fullyQuiet: false });
});

test('semua di bawah ambang tidak pernah menghilangkan seluruh audio', () => {
  const wav = audio(8000, 1, 8000, () => 0);
  assert.deepEqual(detectQuiet(wav, DEFAULTS), { cuts: [], fullyQuiet: true });
  assert.equal(readWav(encodeWav(wav)).frames, wav.frames);
});

test('jeda terlalu pendek atau habis oleh tepi dipertahankan', () => {
  const wav = audio(8000, 1, 8000, f => f >= 2400 && f < 5600 ? 0 : 5000);
  assert.equal(detectQuiet(wav, DEFAULTS).cuts.length, 0);
  assert.equal(detectQuiet(wav, { db: -40, minMs: 200, edgeMs: 200 }).cuts.length, 0);
});

test('blok terakhir yang lebih pendek tetap dihitung', () => {
  const wav = audio(8000, 1, 3207, f => f < 1600 ? 2500 : 0);
  const result = detectQuiet(wav, { db: -40, minMs: 200, edgeMs: 0 });
  assert.deepEqual(result.cuts.map(({ start, end }) => [start, end]), [[1600, 3207]]);
});

test('RIFF dengan chunk metadata ganjil plus padding dapat dibaca', () => {
  const original = encodeWav(audio(8000, 1, 50, i => i));
  const withMetadata = new Uint8Array(original.length + 10);
  withMetadata.set(original.subarray(0, 12));
  withMetadata.set([74, 85, 78, 75, 1, 0, 0, 0, 19, 0], 12);
  withMetadata.set(original.subarray(12), 22);
  new DataView(withMetadata.buffer).setUint32(4, withMetadata.length - 8, true);
  assert.deepEqual(readWav(withMetadata).data, readWav(original).data);
});

test('parser menolak file terpotong, frame parsial, dan format selain PCM 16-bit', () => {
  const original = encodeWav(audio(8000, 1, 50, i => i));
  assert.throws(() => readWav(original.subarray(0, 50)), /Panjang RIFF/);
  const bad = original.slice();
  bad[34] = 8;
  assert.throws(() => readWav(bad), /PCM 16-bit/);
  const partial = original.slice();
  new DataView(partial.buffer).setUint32(40, 99, true);
  assert.throws(() => readWav(partial), /frame audio tidak lengkap/);
});

test('ekspor menolak potongan bertabrakan atau membuang semua frame', () => {
  const wav = audio(8000, 1, 10, i => i);
  assert.throws(() => encodeWav(wav, [{ start: 0, end: 5 }, { start: 4, end: 8 }]), /beririsan/);
  assert.throws(() => encodeWav(wav, [{ start: 0, end: 10 }]), /menyisakan/);
});

test('statistik waveform menangkap puncak kanal terbesar dan PCM minimum', () => {
  const wav = audio(8000, 2, 4, (f, c) => f === 0 && c === 1 ? -32768 : 0);
  assert.deepEqual([...waveform(wav, 2)], [1, 0]);
});

test('validasi parameter menolak nilai kosong, di luar batas, atau pecahan', () => {
  const wav = audio(8000, 1, 10, i => i);
  for (const params of [{ db: -71 }, { minMs: NaN }, { edgeMs: 10.5 }]) {
    assert.throws(() => detectQuiet(wav, { ...DEFAULTS, ...params }), /Atur ambang/);
  }
});
