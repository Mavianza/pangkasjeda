"""Uji hasil paket HTML melalui Chromium dan baca WAV dengan pustaka standar Python."""
from pathlib import Path
import io
import os
import struct
import subprocess
import unittest
import wave

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def make_wav(channels, rate, width, samples):
    handle = io.BytesIO()
    with wave.open(handle, "wb") as f:
        f.setparams((channels, width, rate, 0, "NONE", "not compressed"))
        f.writeframes(samples)
    return handle.getvalue()


def read_wav(raw):
    with wave.open(io.BytesIO(raw), "rb") as f:
        return f.getframerate(), f.getnchannels(), f.readframes(f.getnframes())


class BrowserFlow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        runner = sync_playwright().start()
        cls.addClassCleanup(runner.stop)
        cls.browser = runner.chromium.launch(
            executable_path=os.getenv("PJ_CHROMIUM"), args=["--no-sandbox", "--mute-audio"]
        )
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.context = self.browser.new_context(viewport={"width": 1366, "height": 768}, accept_downloads=True)
        self.addCleanup(self.context.close)
        self.page = self.context.new_page()
        self.page.set_default_timeout(10000)
        self.errors, self.network = [], []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page.on("request", lambda req: self.network.append(req.url) if req.url.startswith(("https:", "http:")) else None)
        self.page.goto((ROOT / "index.html").as_uri())

    def tearDown(self):
        self.assertEqual(self.errors, [])
        self.assertEqual(self.network, [])

    def shot(self, name, full=False):
        folder = os.getenv("PJ_SHOTS")
        if folder:
            dest = Path(folder)
            dest.mkdir(parents=True, exist_ok=True)
            self.page.screenshot(path=dest / (name + ".png"), full_page=full)

    def example(self):
        self.page.get_by_role("button", name="Coba Contoh").click()
        expect(self.page.locator("#duration")).to_have_text("6,92 dtk")
        expect(self.page.locator("#selection")).to_have_text("3 dari 3 dipilih")

    def download(self):
        with self.page.expect_download() as dl:
            self.page.get_by_role("button", name="Unduh WAV hasil").click()
        self.assertTrue(dl.value.suggested_filename.endswith("-pangkas.wav"))
        return dl.value.path().read_bytes()

    def input(self, name, raw):
        self.page.locator("#file").set_input_files({"name": name, "mimeType": "audio/wav", "buffer": raw})

    def test_example_preview_cut_toggle_and_exact_export(self):
        expect(self.page.locator("#save")).to_be_disabled()
        self.shot("awal")
        self.example()
        self.shot("hasil")
        self.page.get_by_role("button", name="Siapkan pratinjau").click()
        expect(self.page.locator("#preview")).to_be_visible()
        self.page.wait_for_function("Math.abs(document.querySelector('#preview').duration - 6.92) < .001")
        self.shot("pratinjau")
        self.page.get_by_role("button", name="Putar jeda 1", exact=True).click()
        self.page.wait_for_function("document.querySelector('#original').currentTime >= 1.52")
        self.page.locator("#original").evaluate("(a) => a.pause()")
        self.page.get_by_role("checkbox", name="Potong jeda 1", exact=True).uncheck()
        expect(self.page.locator("#preview")).to_be_hidden()
        expect(self.page.locator("#duration")).to_have_text("7,88 dtk")
        self.page.get_by_role("checkbox", name="Potong jeda 1", exact=True).check()
        expect(self.page.locator("#duration")).to_have_text("6,92 dtk")
        output = self.download()
        source = subprocess.check_output(
            ["node", "--input-type=module", "-e", "import {exampleWav} from './src/audio.mjs';process.stdout.write(exampleWav())"], cwd=ROOT
        )
        _, _, data = read_wav(source)
        rate, channels, payload = read_wav(output)
        self.assertEqual((rate, channels), (16000, 1))
        self.assertEqual(payload, b"".join(data[a * 2:b * 2] for a, b in [(0, 24320), (39680, 69120), (90880, 117120), (129280, 160000)]))
        if os.getenv("PJ_SHOTS"):
            folder = Path(os.environ["PJ_SHOTS"])
            (folder / "contoh-asli.wav").write_bytes(source)
            (folder / "contoh-hasil.wav").write_bytes(output)

    def test_invalid_import_preserves_current_frames_and_selection(self):
        self.example()
        self.page.get_by_role("checkbox", name="Potong jeda 1", exact=True).uncheck()
        prior = self.download()
        self.input("rusak.wav", b"RIFF tidak valid")
        expect(self.page.locator("#notice")).to_contain_text("harus WAV RIFF")
        expect(self.page.locator("#source-info")).to_contain_text("nada-contoh.wav")
        expect(self.page.locator("#selection")).to_have_text("2 dari 3 dipilih")
        self.shot("gagal")
        self.assertEqual(self.download(), prior)

    def test_custom_stereo_and_no_cuts_passthrough(self):
        samples = struct.pack("<hh", 0, 3000) * 8000
        self.input("kanan.wav", make_wav(2, 8000, 2, samples))
        expect(self.page.locator("#source-info")).to_contain_text("stereo")
        expect(self.page.locator("#selection")).to_have_text("0 dari 0 dipilih")
        self.assertEqual(read_wav(self.download()), (8000, 2, samples))

    def test_reanalysis_and_validation(self):
        self.example()
        self.page.locator("#edge").fill("9999")
        expect(self.page.locator("#save")).to_be_disabled()
        self.page.locator("#analyze").click()
        expect(self.page.locator("#notice")).to_contain_text("Atur ambang")
        expect(self.page.locator("#save")).to_be_disabled()
        self.page.locator("#edge").fill("0")
        self.page.get_by_role("button", name="Analisis ulang").click()
        expect(self.page.locator("#duration")).to_have_text("6,20 dtk")
        self.assertEqual(len(read_wav(self.download())[2]), 198400)

    def test_keyboard_processing_and_phone(self):
        self.page.add_init_script("""
            const originalTimeout = window.setTimeout;
            window.setTimeout = (f,d,...a) => originalTimeout(f,d===65?950:d,...a);
        """)
        self.page.reload()
        self.page.keyboard.press("Tab")
        expect(self.page.locator("#file")).to_be_focused()
        self.page.keyboard.press("Tab")
        expect(self.page.locator("#example")).to_be_focused()
        self.page.keyboard.press("Enter")
        expect(self.page.locator("#notice")).to_contain_text("Membuat dan membaca")
        self.shot("proses")
        expect(self.page.locator("#duration")).to_have_text("6,92 dtk")
        for width in (390, 320):
            self.page.set_viewport_size({"width": width, "height": 844})
            self.assertLessEqual(self.page.evaluate("document.documentElement.scrollWidth"), width)
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.shot("ponsel", full=True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
