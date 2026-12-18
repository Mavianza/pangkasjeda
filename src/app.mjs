import { MAX_BYTES, readWav, detectQuiet, encodeWav, waveform, exampleWav } from './audio.mjs';

const by = id => document.getElementById(id);
const original = by('original');
const preview = by('preview');
const canvas = by('wave');
const file = by('file');
const settings = ['db', 'min', 'edge'].map(by);
const number = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
let audio = null;
let sourceName = '';
let peaks = null;
let cuts = [];
let selection = new Set();
let ready = false;
let busy = false;
let originalUrl = '';
let previewUrl = '';
let auditionEnd = null;
let frame = 0;

function seconds(n) { return number.format(n) + ' dtk'; }
function time(n) { return seconds(n / audio.rate); }
function say(text, state = 'idle') {
  by('notice').textContent = text;
  by('notice').dataset.state = state;
}
function settingsValue() {
  return { db: settings[0].valueAsNumber, minMs: settings[1].valueAsNumber, edgeMs: settings[2].valueAsNumber };
}
function selectedCuts() { return cuts.filter((_, i) => selection.has(i)); }
function sync() {
  for (const element of [file, by('example'), ...settings]) element.disabled = busy;
  by('file-label').dataset.busy = busy ? 'yes' : 'no';
  by('analyze').disabled = busy || !audio;
  for (const element of [by('save'), by('build-preview')]) element.disabled = busy || !ready;
  for (const element of by('cuts').querySelectorAll('button,input')) element.disabled = busy;
}
function blobUrl(bytes) {
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}
function clearPreview() {
  preview.pause();
  preview.removeAttribute('src');
  preview.load();
  preview.hidden = true;
  by('build-preview').hidden = false;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
}

function draw() {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#17342e';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#426254';
  ctx.lineWidth = 1;
  for (let i = 1; i <= 9; i++) {
    const x = Math.round(width * i / 10) + .5;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(0, height / 2); ctx.lineTo(width, height / 2); ctx.stroke();
  if (!audio) return;

  for (const cut of selectedCuts()) {
    const x = cut.start * width / audio.frames;
    const end = cut.end * width / audio.frames;
    ctx.fillStyle = '#785525';
    ctx.fillRect(x, 0, end - x, height);
    ctx.strokeStyle = '#dcba75';
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x, height);
    ctx.moveTo(end, 0); ctx.lineTo(end, height);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.fillStyle = '#b8ead3';
  const spacing = width / peaks.length;
  for (let i = 0; i < peaks.length; i++) {
    const half = Math.max(.75, peaks[i] * height * .8);
    ctx.fillRect(i * spacing, height / 2 - half, Math.max(.75, spacing * .78), 2 * half);
  }
  if (original.currentTime > 0) {
    const x = Math.min(width - 1, original.currentTime * audio.rate / audio.frames * width);
    ctx.fillStyle = '#fff4d4';
    ctx.fillRect(x, 0, 2, height);
  }
}

function summary() {
  const removed = selectedCuts().reduce((total, cut) => total + cut.end - cut.start, 0);
  by('duration').textContent = ready ? time(audio.frames - removed) : 'Belum ada hasil';
  by('savings').textContent = ready ? 'Dipangkas ' + time(removed) + ' dari ' + time(audio.frames) : 'Jalankan analisis agar hasil tersedia.';
  by('legend').hidden = !ready || !selection.size;
  by('selection').textContent = ready ? selection.size + ' dari ' + cuts.length + ' dipilih' : 'Belum dianalisis';
  canvas.setAttribute('aria-label', audio ? 'Gelombang audio ' + time(audio.frames) + ', ' + selection.size + ' potongan dipilih' : 'Belum ada gelombang audio');
  draw();
}

function audition(cut) {
  preview.pause();
  original.currentTime = cut.start / audio.rate;
  auditionEnd = cut.end / audio.rate;
  original.play().catch(() => say('Pemutaran gagal. Coba kontrol Dengar asli.', 'error'));
}

function rows() {
  by('cuts').replaceChildren();
  by('list').hidden = !cuts.length;
  by('cuts-empty').hidden = !!cuts.length;
  by('cuts-empty').textContent = ready ? 'Tidak ada jeda yang memenuhi pengaturan. WAV hasil mempertahankan seluruh audio.' :
    'Setelah analisis, centang hanya bagian yang ingin kamu buang.';
  for (const [i, cut] of cuts.entries()) {
    const row = document.createElement('tr');
    for (let k = 0; k < 5; k++) row.append(document.createElement('td'));
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = selection.has(i);
    checkbox.setAttribute('aria-label', 'Potong jeda ' + (i + 1));
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selection.add(i);
      else selection.delete(i);
      clearPreview();
      summary();
      say('Pilihan potongan diperbarui. Siapkan pratinjau atau unduh hasil baru.', 'ok');
    });
    row.cells[0].append(checkbox);
    row.cells[1].textContent = time(cut.start);
    row.cells[2].textContent = time(cut.end);
    row.cells[3].textContent = time(cut.end - cut.start);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = 'Putar';
    button.setAttribute('aria-label', 'Putar jeda ' + (i + 1));
    button.addEventListener('click', () => audition(cut));
    row.cells[4].append(button);
    by('cuts').append(row);
  }
}

function applyFindings(findings) {
  ready = true;
  cuts = findings.cuts;
  selection = new Set(cuts.map((_, i) => i));
  clearPreview();
  rows();
  summary();
  say(findings.fullyQuiet ? 'Seluruh rekaman berada di bawah ambang. Audio dipertahankan.' :
    'Analisis selesai. Tinjau ' + cuts.length + ' usulan sebelum mengunduh.', 'ok');
}

async function work(waitText, task) {
  if (busy) return;
  busy = true;
  say(waitText);
  sync();
  try {
    await new Promise(resolve => setTimeout(resolve, 65));
    await task();
  } catch (error) {
    say(error instanceof Error ? error.message : 'Audio tidak dapat diproses.', 'error');
  } finally {
    busy = false;
    sync();
  }
}

function load(bytes, name) {
  const next = readWav(bytes);
  const findings = detectQuiet(next, settingsValue());
  const wave = waveform(next);
  const url = blobUrl(bytes);
  original.pause();
  original.src = url;
  if (originalUrl) URL.revokeObjectURL(originalUrl);
  originalUrl = url;
  audio = next;
  sourceName = name;
  peaks = wave;
  by('source-info').textContent = name + ' · ' + (next.channels === 1 ? 'mono' : 'stereo') + ' · ' + next.rate + ' Hz';
  by('empty').hidden = true;
  by('playback').hidden = false;
  by('end-time').textContent = time(next.frames);
  applyFindings(findings);
}

by('example').addEventListener('click', () => work('Membuat dan membaca audio contoh…', () => load(exampleWav(), 'nada-contoh.wav')));
file.addEventListener('change', async () => {
  const selected = file.files[0];
  if (!selected) return;
  await work('Membaca WAV dan mencari jeda…', async () => {
    if (selected.size > MAX_BYTES) throw new Error('Berkas melebihi batas 24 MiB.');
    load(new Uint8Array(await selected.arrayBuffer()), selected.name);
  });
  file.value = '';
});
by('analyze').addEventListener('click', () => work('Menghitung RMS per blok…', () => applyFindings(detectQuiet(audio, settingsValue()))));
for (const input of settings) input.addEventListener('input', () => {
  if (!audio) return;
  ready = false;
  cuts = [];
  selection = new Set();
  clearPreview();
  rows();
  summary();
  say('Pengaturan berubah. Klik Analisis ulang untuk menerapkan.');
  sync();
});

by('build-preview').addEventListener('click', () => work('Menyusun pratinjau WAV…', () => {
  original.pause();
  previewUrl = blobUrl(encodeWav(audio, selectedCuts()));
  preview.src = previewUrl;
  preview.hidden = false;
  by('build-preview').hidden = true;
  say('Pratinjau siap. Gunakan kontrol Dengar hasil.', 'ok');
}));

by('save').addEventListener('click', () => work('Menyiapkan WAV hasil…', () => {
  const url = blobUrl(encodeWav(audio, selectedCuts()));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = (sourceName.replace(/\.wav$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').slice(0, 100) || 'audio') + '-pangkas.wav';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  say('WAV hasil siap. Sampel pada bagian yang dipertahankan disalin langsung.', 'ok');
}));

function tick() {
  if (auditionEnd !== null && original.currentTime >= auditionEnd) original.pause();
  draw();
  if (!original.paused) frame = requestAnimationFrame(tick);
}
original.addEventListener('play', () => {
  preview.pause();
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(tick);
});
original.addEventListener('pause', () => {
  auditionEnd = null;
  cancelAnimationFrame(frame);
  draw();
});
original.addEventListener('seeked', draw);
original.addEventListener('ended', draw);
preview.addEventListener('play', () => original.pause());
draw();
sync();
