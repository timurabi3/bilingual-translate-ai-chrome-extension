"""Run python3 tests/test_installer.py. No network, Chrome or external fixtures."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest
import zipfile


SCRIPT = Path(__file__).resolve().parents[1] / "install.sh"
REPO = "timurabi3/bilingual-translate-ai-chrome-extension"
ASSET = "bilingual-translate-9.0.0.zip"
MANIFEST = {"manifest_version": 3, "name": "__MSG_extName__"}


class InstallerTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.bin = self.root / "bin"
        self.bin.mkdir()
        self.home = self.root / "isolated home"
        self.home.mkdir()
        self.dest = self.home / "extension folder"
        self.env = {
            "PATH": f"{self.bin}:/usr/bin:/bin:/usr/sbin:/sbin",
            "HOME": str(self.home),
            "INSTALL_DIR": str(self.dest),
            "NO_OPEN": "1",
            "TEST_ROOT": str(self.root),
            "TMPDIR": str(self.root),
        }
        self.stub("curl", r"""
output=""
url=""
budget=0
connect=0
speed=0
window=0
while (( $# )); do
    case "$1" in
      --max-time) budget="$2"; shift ;;
      --connect-timeout) connect="$2"; shift ;;
      --speed-limit) speed="$2"; shift ;;
      --speed-time) window="$2"; shift ;;
      -o) output="$2"; shift ;;
      https://*) url="$1" ;;
    esac
    shift
done
if [[ "$url" == https://api.github.com/* ]]; then
    [[ -z "${NO_METADATA:-}" ]] || exit 22
    cat "$TEST_ROOT/metadata.json"
    exit
fi
printf '%s\n' "$url" >> "$TEST_ROOT/urls"
if [[ -n "${SLOW_TRANSFER:-}" ]]; then
    # A slow download needs 600 seconds. A stalled connection needs a much
    # shorter cutoff. Record the policy without sleeping in the test suite.
    (( budget >= 600 && budget <= 3600 && connect > 0 && connect <= 30 )) || exit 28
    (( speed >= 1 && speed <= 1024 && window >= 30 && window <= 90 )) || exit 28
fi
if [[ -n "${STALL:-}" ]]; then
    printf 'partial' > "$output"
    exit 28
fi
if [[ -n "${WAIT_FOR_TEST:-}" ]]; then
    touch "$TEST_ROOT/downloading"
    while [[ ! -e "$TEST_ROOT/release" ]]; do sleep 0.05; done
fi
cp "$TEST_ROOT/fixture.zip" "$output"
""")
        self.stub("mv", r"""
/bin/mv "$@" || exit 1
if [[ "$2" == */previous ]]; then
    if [[ -n "${FAIL_AFTER_BACKUP:-}" ]]; then exit 13; fi
    if [[ -n "${RACE_AFTER_BACKUP:-}" ]]; then
        mkdir "$INSTALL_DIR"
        echo 'unrelated' > "$INSTALL_DIR/keep"
    fi
fi
""")
        self.stub("unzip", r"""
touch "$TEST_ROOT/unzipped"
exec /usr/bin/unzip "$@"
""")
        self.archive(MANIFEST)

    def stub(self, name, script):
        p = self.bin / name
        p.write_text("#!/bin/bash\nset -eu\n" + script)
        p.chmod(0o755)

    def archive(self, manifest):
        p = self.root / "fixture.zip"
        with zipfile.ZipFile(p, "w") as archive:
            archive.writestr("extension/manifest.json", json.dumps(manifest, ensure_ascii=False))
            archive.writestr("extension/popup/popup.html", '')
            archive.writestr("extension/background/worker.js", '')
            archive.writestr("extension/_locales/en/messages.json", '{"extName":{"message":"Bilingual Translate"}}')
        digest = hashlib.sha256(p.read_bytes()).hexdigest()
        metadata = {"assets": [{
            "name": ASSET,
            "browser_download_url": f"https://github.com/{REPO}/releases/download/v9.0.0/{ASSET}",
            "digest": "sha256:" + digest,
        }]}
        (self.root / "metadata.json").write_text(json.dumps(metadata))

    def install(self, **extra):
        return subprocess.run(
            ["/bin/bash", str(SCRIPT)], cwd=self.home, env={**self.env, **extra},
            text=True, capture_output=True, timeout=15,
        )

    def assert_installs(self):
        proc = self.install()
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(json.loads((self.dest / "manifest.json").read_text()), MANIFEST)

    def test_existing_unrelated_or_hidden_files_are_preserved(self):
        self.dest.mkdir()
        for filename in ["private file", ".hidden"]:
            p = self.dest / filename
            p.write_text("unchanged")
            self.assertNotEqual(self.install().returncode, 0)
            self.assertEqual(p.read_text(), "unchanged")
            p.unlink()

    def test_symbolic_link_is_left_alone(self):
        target = self.root / "elsewhere"
        target.mkdir()
        self.dest.symlink_to(target)
        self.assertNotEqual(self.install(INSTALL_DIR=str(self.dest) + "/").returncode, 0)
        self.assertTrue(self.dest.is_symlink())
        self.assertEqual(list(target.iterdir()), [])

    def test_wrong_extension_is_rejected(self):
        self.archive({"manifest_version": 3, "name": "Another extension"})
        self.assertNotEqual(self.install().returncode, 0)
        self.assertFalse(self.dest.exists())

    def test_empty_directory_and_rolling_backup(self):
        self.dest.mkdir()
        self.assert_installs()
        (self.dest / "previous file").write_text("unchanged")
        self.assert_installs()
        self.assertFalse((self.dest / "previous file").exists())
        old = list(self.home.glob("*/previous/previous file"))
        self.assertEqual(len(old), 1)
        self.assertEqual(old[0].read_text(), "unchanged")

    def test_failed_upgrade_restores_previous_folder(self):
        self.assert_installs()
        (self.dest / "original").touch()
        self.assertNotEqual(self.install(FAIL_AFTER_BACKUP="1").returncode, 0)
        self.assertTrue((self.dest / "original").exists())
        self.assert_installs()

    def test_slow_download_can_finish_without_allowing_indefinite_stalls(self):
        result = self.install(SLOW_TRANSFER="1")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads((self.dest / "manifest.json").read_text()), MANIFEST)

    def test_partial_download_keeps_the_old_folder_and_releases_the_lock(self):
        self.assert_installs()
        (self.dest / "keep").touch()
        (self.root / "unzipped").unlink()
        result = self.install(STALL="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / "unzipped").exists())
        self.assertTrue((self.dest / "keep").is_file())
        self.assert_installs()

    def test_hash_mismatch_fails_before_extraction(self):
        with (self.root / "fixture.zip").open("ab") as archive:
            archive.write(b"unexpected change")
        result = self.install()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / "unzipped").exists())
        self.assertFalse(self.dest.exists())

    def test_no_metadata_uses_version_pinned_checksum(self):
        result = self.install(NO_METADATA="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("/releases/download/v", (self.root / "urls").read_text())
        self.assertFalse((self.root / "unzipped").exists())
        self.assertFalse(self.dest.exists())

    def test_another_installer_cannot_enter_during_download(self):
        first = subprocess.Popen(
            ["/bin/bash", str(SCRIPT)], cwd=self.home,
            env={**self.env, "WAIT_FOR_TEST": "1"}, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        try:
            deadline = time.monotonic() + 8
            while not (self.root / "downloading").exists():
                self.assertIsNone(first.poll())
                self.assertLess(time.monotonic(), deadline)
                time.sleep(0.02)
            second = self.install()
            self.assertNotEqual(second.returncode, 0)
            self.assertFalse(self.dest.exists())
        finally:
            (self.root / "release").touch()
            _, err = first.communicate(timeout=10)
        self.assertEqual(first.returncode, 0, err)
        self.assert_installs()

    def test_racing_destination_never_receives_nested_files(self):
        self.assert_installs()
        (self.dest / "previous file").touch()
        self.assertNotEqual(self.install(RACE_AFTER_BACKUP="1").returncode, 0)
        self.assertEqual([p.name for p in self.dest.iterdir()], ["keep"])
        self.assertEqual(len(list(self.home.glob("*/previous/previous file"))), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
