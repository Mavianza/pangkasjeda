# PangkasJeda

Temukan jeda panjang di rekaman WAV, pilih potongan lewat gelombang audio, lalu unduh hasilnya.

**[Unduh ZIP](https://github.com/Mavianza/pangkasjeda/archive/refs/heads/main.zip)** · [Klip alur](docs/alur.gif) · [WAV asli contoh](docs/contoh-asli.wav) · [WAV hasil contoh](docs/contoh-hasil.wav)

![PangkasJeda menampilkan gelombang rekaman 10 detik dan tiga usulan potongan dengan durasi hasil 6,92 detik.](docs/hasil.webp)

Edisi 19 Desember 2026. Gambar di atas diambil dari aplikasi yang berjalan. Tersedia juga tampilan [awal](docs/awal.webp), [proses](docs/proses.webp), [pratinjau](docs/pratinjau.webp), [impor gagal](docs/gagal.webp), dan [ponsel](docs/ponsel.webp).

## Coba langsung

1. Ekstrak ZIP lalu buka **index.html** di Chromium atau browser modern. Paket sudah berisi HTML siap dibuka. Tidak perlu server atau pemasangan pustaka.
2. Klik **Coba Contoh**. Tiga potongan dari gelombang audio sintetis langsung muncul. Gunakan tombol **Putar** di tiap baris untuk mendengarkan rentang yang diusulkan.
3. Hilangkan centang pada jeda yang ingin dipertahankan. Gunakan **Siapkan pratinjau** lalu kontrol **Dengar hasil** untuk membandingkannya dengan sumber.
4. Klik **Unduh WAV hasil**. Untuk data sendiri, klik **Buka WAV**, sesuaikan pengaturan bila perlu, lalu **Analisis ulang** sebelum mengunduh.

Contoh bawaan terdiri dari nada dan jeda sintetis tanpa data pribadi, berdurasi **10,00 detik** pada 16 kHz mono. Dengan ambang −40 dBFS, jeda minimum 500 ms, dan tepi 120 ms per sisi, hasilnya **6,92 detik**. Penghematan durasi **3,08 detik** berasal dari tiga potongan berikut.

| Potongan | Rentang pada audio asli | Durasi |
|---|---|---|
| 1 | 1,52–2,48 detik | 0,96 detik |
| 2 | 4,32–5,68 detik | 1,36 detik |
| 3 | 7,32–8,08 detik | 0,76 detik |

## Masalah dan ruang lingkup

Mahasiswa, pengajar, dan editor rekaman pendek dapat memakai PangkasJeda untuk meringkas jeda panjang sambil meninjau satu per satu. **TandaTayang** membantu menandai bab di linimasa video. PangkasJeda mengubah durasi audio melalui pemilihan rentang dan menghasilkan berkas WAV baru. Contoh dikembangkan untuk pengujian teknis, tanpa wawancara atau pengujian lapangan.

Rujukan pemotongan jeda berbasis ambang dan durasi adalah [manual Truncate Silence dari Audacity](https://manual.audacityteam.org/man/truncate_silence.html), diakses 19 Desember 2026. Penafsiran kanal, sample rate, block alignment, dan bit depth PCM mengacu pada [Microsoft Learn WAVEFORMATEX](https://learn.microsoft.com/windows/win32/api/mmreg/ns-mmreg-waveformatex), diakses 19 Desember 2026. Algoritma dan antarmuka aplikasi ini dibuat sendiri dan tidak memakai kode Audacity.

## Aturan deteksi dan jaminan hasil

- Decoder memeriksa RIFF/WAVE, batas berkas/chunk, format PCM 16-bit, sample rate, block alignment, dan frame lengkap. Chunk tambahan yang tidak diperlukan dilewati, termasuk padding jika ukurannya ganjil.
- Analisis memakai blok sekitar 20 ms. Energi adalah rerata kuadrat sampel per kanal. Untuk stereo, blok dianggap pelan jika **kedua kanal** berada di bawah atau sama dengan ambang. Blok yang berurutan digabung, durasi minimum diterapkan, lalu tepi pada kedua sisi disisakan.
- Daftar potongan memakai interval frame setengah terbuka `[mulai, akhir)`. Ekspor hanya menghapus interval yang dicentang. **Byte PCM dari frame yang dipertahankan identik dan tetap berurutan**, dengan sample rate dan kanal yang sama. WAV baru berisi header PCM standar. Jika seluruh rekaman berada di bawah ambang, tidak ada potongan otomatis.
- Berkas dimuat ke kandidat yang diperiksa sebelum mengganti sumber aktif. **Impor rusak tidak mengubah audio, centang potongan, maupun hasil unduhan aktif.** Perubahan pengaturan membatalkan hasil lama hingga dianalisis ulang. Perubahan centang membatalkan pratinjau yang sudah dibangun.

### Batas

Versi ini mendukung satu WAV RIFF PCM 16-bit mono/stereo, 8–96 kHz, maksimal 24 MiB dan 120 detik. MP3, PCM 24-bit, float, WAVE_FORMAT_EXTENSIBLE, dan RF64 belum didukung. File tidak dikirim ke server. Penyimpanan sesi bersifat sementara. WAV hasil menyimpan audio terpilih, tanpa menyalin metadata, cue point, atau tag dari rekaman asal.

Energi rendah bisa berisi ucapan pelan atau detail yang penting. Putar dan tinjau potongan. Sambungan dilakukan dengan salinan frame langsung, jadi potongan di dekat transien atau offset DC dapat menimbulkan klik. Belum ada crossfade karena fitur tersebut akan mengubah sampel di batas. Pengujian memakai rekaman sintetis dan satu suara stereo sintetis, tanpa uji rekaman lapangan, ponsel fisik, Safari, atau Firefox.

## Struktur dan pengujian

| Bagian | Peran |
|---|---|
| `src/audio.mjs` | Baca/tulis RIFF PCM, analisis RMS, waveform, dan pembuat audio contoh. Terpisah dari UI. |
| `src/app.mjs`, `src/shell.html`, `src/style.css` | Impor, keputusan per jeda, gelombang, pratinjau, dan unduhan. |
| `build.mjs`, `index.html` | Gabungkan sumber menjadi HTML statis yang bisa dibuka langsung. |
| `test/` dan `docs/` | Tes Node dan Chromium, screenshot, klip, serta WAV contoh. |

Dijalankan pada Linux dengan Node.js 24.24.0, Chromium 158.0.8127.0, dan Playwright 1.62.0.

- **11 tes Node lulus.** Meliputi interval contoh, byte PCM stereo, kanal tunggal yang aktif, rekaman serba pelan, blok terakhir, batas tepi, chunk ganjil berpadded, validasi format dan parameter, serta penolakan potongan beririsan.
- **5 tes Chromium lulus.** Memuat contoh, menyiapkan pratinjau, memutar salah satu jeda, mengganti pilihan, menguji WAV stereo, menolak impor rusak, dan menguji ulang setelah perubahan ambang/tepi. Pembanding berkas menggunakan pustaka WAV standar Python untuk memeriksa byte PCM hasil. Browser tidak melakukan permintaan HTTP selama tes. Fokus keyboard serta tidak adanya overflow pada 390 dan 320 px ikut diperiksa.
- **Build dapat diulang.** Setelah ZIP diekstrak ke folder baru, HTML dibangun ulang dan hasilnya cocok byte demi byte. Kedua kelompok tes dijalankan ulang dari folder tersebut.

```bash
npm run build
npm test
python -m pip install -r requirements-test.txt
python -m playwright install chromium
python test/browser.py
```

Node dan Python hanya digunakan untuk pengembangan dan tes. Untuk Chromium yang sudah tersedia, set `PJ_CHROMIUM` ke path executable. Gunakan `PJ_SHOTS` untuk menyimpan screenshot dan WAV hasil tes.

## Kalau proyek ini dilanjutkan

Versi sekarang memproses satu WAV dengan keputusan manual per jeda. WAV hasil dapat digunakan kembali sebagai WAV masukan, sedangkan pilihan potongan belum disimpan sebagai proyek.

| Tahap | Siapa dan fitur paling bernilai | Bagian yang dipakai ulang | Asumsi yang diuji |
|---|---|---|---|
| 1. Buat proyek yang bisa dilanjutkan | Mahasiswa yang mengedit rekaman berulang. Ekspor keputusan potong berbasis frame sebagai JSON berversi dengan identitas sumber. | Interval, validasi frame, parser WAV, dan UI pilihan. | Periksa apakah membuka ulang dan mengubah satu pilihan menghemat waktu dibanding analisis ulang. |
| 2. Tinjau sambungan dengan lebih teliti | Editor wawancara pendek. Tambahkan zoom sekitar tepi dan opsi crossfade yang dapat dimatikan. | Gelombang, pratinjau, interval, dan serializer PCM. | Dengarkan hasil pada ucapan nyata untuk mengukur apakah klik sambungan berkurang tanpa merusak konsonan. |
