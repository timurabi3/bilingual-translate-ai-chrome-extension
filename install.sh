#!/usr/bin/env bash
set -euo pipefail

EXT_NAME="Bilingual Translate"
REPO="timurabi3/bilingual-translate-ai-chrome-extension"
DEST="${INSTALL_DIR:-$HOME/Downloads/bilingual-translate}"
FALLBACK_URL="https://github.com/${REPO}/releases/download/v1.1.9/bilingual-translate-1.1.9.zip"
FALLBACK_SHA256="620f709a2d4b8a96327fed67006f82a7c3f5d50aee06b6e862b7e63ff4c27912"

# Never delete a caller-supplied path. Build beside the final folder so that a
# failed download, unpack or validation leaves the existing install alone.
fail() { printf '%s\n' "$1" >&2; exit 1; }
is_extension() {
  [[ -f "$1/manifest.json" && ! -L "$1/manifest.json" ]] &&
    grep -Eq '"manifest_version"[[:space:]]*:[[:space:]]*3([[:space:],}]|$)' "$1/manifest.json" || return 1
  [[ -f "$1/popup/popup.html" && -f "$1/background/worker.js" && -f "$1/_locales/en/messages.json" ]] &&
    grep -Eq '"name"[[:space:]]*:[[:space:]]*"__MSG_extName__"' "$1/manifest.json" &&
    grep -Eq '"message"[[:space:]]*:[[:space:]]*"Bilingual Translate"' "$1/_locales/en/messages.json"
}

while [[ "$DEST" == */ && "$DEST" != / ]]; do DEST="${DEST%/}"; done
case "$DEST" in
  /|.|..|*/.|*/..) fail "Choose a dedicated extension folder." ;;
  /*) ;;
  *) DEST="$PWD/$DEST" ;;
esac
[[ ! -L "$DEST" ]] || fail "Installation path is a symbolic link. Choose a dedicated folder."
PARENT="$(dirname "$DEST")"
mkdir -p "$PARENT"
PARENT="$(cd "$PARENT" && pwd -P)"
DEST="$PARENT/$(basename "$DEST")"
# Serialise installs for this destination, including downloads and rollback.
LOCK="$PARENT/.$(basename "$DEST").install-lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  fail "Cannot acquire $LOCK. Check for an installation already in progress."
fi
TMP=""
BACKUP=""

# Plain mv silently nests the new directory inside a racing destination.
# Use an exact-path rename on macOS and Linux, including on rollback.
move_exact() {
  [[ ! -e "$2" && ! -L "$2" ]] || return 1
  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import os, sys; os.rename(sys.argv[1], sys.argv[2])' "$1" "$2"
  elif command -v perl >/dev/null 2>&1; then
    perl -e 'rename($ARGV[0], $ARGV[1]) or die "$!\n"' "$1" "$2"
  else
    mv -T "$1" "$2"
  fi
}
cleanup() {
  if [[ -n "$BACKUP" && -d "$BACKUP/previous" && ! -e "$DEST" && ! -L "$DEST" ]]; then
    move_exact "$BACKUP/previous" "$DEST" || printf 'Previous installation remains at %s\n' "$BACKUP/previous" >&2
  fi
  if [[ -n "$TMP" ]]; then rm -rf "$TMP"; fi
  rmdir "$LOCK"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

directory_id() {
  stat -c '%d:%i' "$1" 2>/dev/null || stat -f '%d:%i' "$1"
}
existing_folder=""
if [[ -e "$DEST" ]]; then
  existing_folder="$(directory_id "$DEST")"
  [[ -d "$DEST" && "$DEST" != "$HOME" && "$DEST" != "$HOME/Downloads" ]] ||
    fail "Choose a dedicated extension folder."
  # Include hidden files. An unreadable directory must fail closed, too.
  existing="$(find "$DEST" -mindepth 1 -maxdepth 1 -print -quit)" || fail "Cannot inspect the installation folder."
  if [[ -n "$existing" ]] && ! is_extension "$DEST"; then
    fail "The folder already contains other files. Set INSTALL_DIR to a new folder."
  fi
fi

TMP="$(mktemp -d "$PARENT/.bilingual-translate.XXXXXXXX")"
URL="$FALLBACK_URL"
EXPECTED="$FALLBACK_SHA256"
# Pair the URL and digest from the same release asset. If the API or parser
# is unavailable, the fallback is also a fixed URL with a known checksum.
if command -v python3 >/dev/null 2>&1; then
  if metadata="$(curl -q -fsSL --proto '=https' --max-time 12 \
    "https://api.github.com/repos/$REPO/releases/latest" 2>/dev/null |
    python3 -c '
import json, re, sys
try:
    release = json.load(sys.stdin)
    for asset in release.get("assets", []):
        name = asset["name"]
        url = asset["browser_download_url"]
        digest = asset.get("digest") or ""
        if (re.fullmatch(r"bilingual-translate-[0-9.]+\.zip", name)
                and url.startswith("https://github.com/" + sys.argv[1] + "/releases/download/")
                and url.endswith("/" + name) and not re.search(r"\s", url)
                and re.fullmatch(r"sha256:[0-9a-f]{64}", digest)):
            print(url, digest[7:])
            break
    else:
        sys.exit(1)
except (ValueError, KeyError, TypeError, AttributeError):
    sys.exit(1)
' "$REPO")"; then
    read -r URL EXPECTED <<< "$metadata"
  fi
fi

echo "Downloading ${EXT_NAME}..."
# Keep a slow transfer alive while it makes progress. Bound the connection,
# a sustained stall and the whole transfer independently.
curl -q -fsSL --proto '=https' --connect-timeout 20 \
  --speed-limit 1024 --speed-time 60 --max-time 1800 "$URL" -o "$TMP/ext.zip"
if command -v sha256sum >/dev/null 2>&1; then
  computed="$(sha256sum < "$TMP/ext.zip")"
else
  computed="$(shasum -a 256 < "$TMP/ext.zip")"
fi
[[ "${computed%% *}" == "$EXPECTED" ]] || fail "Downloaded ZIP did not match its SHA-256 checksum."

mkdir -p "$TMP/extract"
unzip -oq "$TMP/ext.zip" -d "$TMP/extract"

MANIFEST="$(find "$TMP/extract" -maxdepth 3 -name 'manifest.json' -print -quit)"
if [[ -z "$MANIFEST" ]]; then
  echo "Error: manifest.json not found in extension archive." >&2
  exit 1
fi
SRC_DIR="$(dirname "$MANIFEST")"

is_extension "$SRC_DIR" || fail "Archive does not contain a valid $EXT_NAME extension."
if [[ -n "$(find "$SRC_DIR" -type l -print -quit)" ]]; then
  fail "Archive contains unsupported symbolic links."
fi

if [[ -n "$existing_folder" ]]; then
  [[ -d "$DEST" && ! -L "$DEST" && "$(directory_id "$DEST")" == "$existing_folder" ]] ||
    fail "Destination changed during the download."
  BACKUP="$(mktemp -d "$PARENT/bilingual-translate-backup.XXXXXXXX")"
  mv "$DEST" "$BACKUP/previous"
  printf 'Previous folder saved at %s\n' "$BACKUP/previous"
fi
move_exact "$SRC_DIR" "$DEST" || fail "Could not install into $DEST. No existing files were overwritten."

echo "Unpacked ${EXT_NAME} -> ${DEST}"
echo "Next: open chrome://extensions -> enable Developer mode -> Load unpacked -> select ${DEST}"
if [[ "${NO_OPEN:-0}" != "1" && "$(uname -s)" == "Darwin" ]]; then
  open "$DEST" || true
fi
