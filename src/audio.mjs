export const MAX_BYTES = 24 * 1024 * 1024;
export const MAX_SECONDS = 120;
export const DEFAULTS = Object.freeze({ db: -40, minMs: 500, edgeMs: 120 });

function fourCC(bytes, offset) {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4));
}

export function readWav(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 44 || bytes.length > MAX_BYTES ||
      fourCC(bytes, 0) !== 'RIFF' || fourCC(bytes, 8) !== 'WAVE') {
    throw new Error('Berkas harus WAV RIFF PCM 16-bit, maksimal 24 MiB.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) + 8 !== bytes.length) throw new Error('Panjang RIFF tidak cocok dengan berkas.');
  let format = null;
  let data = null;
  let cursor = 12;
  while (cursor + 8 <= bytes.length) {
    const name = fourCC(bytes, cursor);
    const size = view.getUint32(cursor + 4, true);
    const start = cursor + 8;
    const end = start + size;
    cursor = end + size % 2;
    if (cursor > bytes.length) throw new Error('Chunk WAV terpotong.');
    if (name === 'fmt ') {
      if (format || size < 16) throw new Error('Chunk format WAV tidak valid.');
      const tag = view.getUint16(start, true);
      const channels = view.getUint16(start + 2, true);
      const rate = view.getUint32(start + 4, true);
      const average = view.getUint32(start + 8, true);
      const frameBytes = view.getUint16(start + 12, true);
      const bits = view.getUint16(start + 14, true);
      if (tag !== 1 || bits !== 16 || ![1, 2].includes(channels) || rate < 8000 || rate > 96000 ||
          frameBytes !== channels * 2 || average !== rate * frameBytes) {
        throw new Error('Gunakan WAV PCM 16-bit mono/stereo, 8–96 kHz.');
      }
      format = { channels, rate, frameBytes };
    }
    if (name === 'data') {
      if (data) throw new Error('WAV dengan lebih dari satu chunk data tidak didukung.');
      data = bytes.subarray(start, end);
    }
  }
  if (cursor !== bytes.length || !format || !data || !data.length || data.length % format.frameBytes) {
    throw new Error('Format atau frame audio tidak lengkap.');
  }
  const frames = data.length / format.frameBytes;
  if (frames / format.rate > MAX_SECONDS) throw new Error('Durasi maksimal 120 detik.');
  return { ...format, frames, data };
}

export function detectQuiet(audio, { db, minMs, edgeMs }) {
  if (!Number.isInteger(db) || db < -70 || db > -18 ||
      !Number.isInteger(minMs) || minMs < 200 || minMs > 5000 ||
      !Number.isInteger(edgeMs) || edgeMs < 0 || edgeMs > 1000) {
    throw new Error('Atur ambang −70 hingga −18 dBFS, jeda 200–5.000 ms, dan tepi 0–1.000 ms.');
  }
  const { frames, rate, channels, frameBytes, data } = audio;
  const wave = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const threshold = 32768 ** 2 * 10 ** (db / 10);
  const block = Math.max(1, Math.round(rate * .02));
  const minFrames = Math.ceil(rate * minMs / 1000);
  const edge = Math.round(rate * edgeMs / 1000);
  const cuts = [];
  let quietStart = null;
  let audible = false;

  function finishQuiet(end) {
    if (quietStart === null) return;
    if (end - quietStart >= minFrames && end - quietStart > 2 * edge) {
      cuts.push({ start: quietStart + edge, end: end - edge, quietStart, quietEnd: end });
    }
    quietStart = null;
  }

  for (let start = 0; start < frames; start += block) {
    const end = Math.min(start + block, frames);
    let left = 0;
    let right = 0;
    for (let f = start; f < end; f++) {
      left += wave.getInt16(f * frameBytes, true) ** 2;
      if (channels === 2) right += wave.getInt16(f * frameBytes + 2, true) ** 2;
    }
    if (Math.max(left, right) / (end - start) <= threshold) quietStart ??= start;
    else {
      audible = true;
      finishQuiet(start);
    }
  }
  finishQuiet(frames);
  return { cuts: audible ? cuts : [], fullyQuiet: !audible };
}

export function encodeWav(audio, cuts = []) {
  const { rate, channels, frameBytes, frames, data } = audio;
  let removed = 0;
  let previous = 0;
  for (const cut of cuts) {
    if (!Number.isSafeInteger(cut.start) || !Number.isSafeInteger(cut.end) ||
        cut.start < previous || cut.end > frames || cut.end <= cut.start) {
      throw new Error('Letak potongan tidak valid atau beririsan.');
    }
    removed += cut.end - cut.start;
    previous = cut.end;
  }
  if (removed >= frames) throw new Error('WAV hasil harus menyisakan audio.');
  const length = (frames - removed) * frameBytes;
  const result = new Uint8Array(44 + length);
  const view = new DataView(result.buffer);
  const write = (offset, str) => result.set([...str].map(c => c.charCodeAt(0)), offset);
  write(0, 'RIFF');
  view.setUint32(4, length + 36, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * frameBytes, true);
  view.setUint16(32, frameBytes, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, length, true);

  let written = 44;
  let asOf = 0;
  for (const { start, end } of cuts) {
    const span = data.subarray(asOf * frameBytes, start * frameBytes);
    result.set(span, written);
    written += span.length;
    asOf = end;
  }
  result.set(data.subarray(asOf * frameBytes), written);
  return result;
}

export function waveform(audio, slots = 640) {
  const points = new Float32Array(slots);
  const data = new DataView(audio.data.buffer, audio.data.byteOffset, audio.data.byteLength);
  for (let f = 0; f < audio.frames; f++) {
    const bin = Math.min(slots - 1, Math.floor(f * slots / audio.frames));
    let peak = Math.abs(data.getInt16(f * audio.frameBytes, true));
    if (audio.channels === 2) peak = Math.max(peak, Math.abs(data.getInt16(f * audio.frameBytes + 2, true)));
    points[bin] = Math.max(points[bin], peak / 32768);
  }
  return points;
}

export function exampleWav() {
  const rate = 16000;
  const active = [[0, 1.4, 220], [2.6, 4.2, 310], [5.8, 7.2, 248], [8.2, 10, 290]];
  const frames = rate * 10;
  const data = new Uint8Array(frames * 2);
  const view = new DataView(data.buffer);
  for (let f = 0; f < frames; f++) {
    const t = f / rate;
    const segment = active.find(([start, end]) => t >= start && t < end);
    if (!segment) continue;
    const [start, end, tone] = segment;
    const ramp = Math.min(1, (t - start) / .025, (end - t) / .025);
    const envelope = ramp * (.38 + .62 * Math.sin(Math.PI * ((t - start) * 3 % 1)) ** 2);
    const v = 15500 * envelope * (.8 * Math.sin(2 * Math.PI * tone * t) + .2 * Math.sin(4 * Math.PI * tone * t));
    view.setInt16(f * 2, Math.round(v), true);
  }
  return encodeWav({ rate, channels: 1, frameBytes: 2, frames, data });
}
