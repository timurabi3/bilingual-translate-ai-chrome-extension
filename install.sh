#!/usr/bin/env bash
set -euo pipefail

EXT_NAME="Bilingual Translate"
REPO="timurabi3/bilingual-translate-ai-chrome-extension"
DEST="${INSTALL_DIR:-$HOME/Downloads/bilingual-translate}"
FALLBACK_URL="https://github.com/${REPO}/releases/download/v1.1.5/bilingual-translate-1.1.5.zip"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

URL=""
if command -v python3 >/dev/null 2>&1; then
  URL="$(curl -fsSL "https://api.github.com/repos/${REPO}/releases/latest" 2>/dev/null | python3 -c '
import json, sys
try:
    data = json.load(sys.stdin)
    for a in data.get("assets", []):
        if a.get("name", "").endswith(".zip"):
            print(a["browser_download_url"])
            break
except Exception:
    pass
' || true)"
fi
URL="${URL:-$FALLBACK_URL}"

echo "Downloading ${EXT_NAME}..."
curl -fsSL "$URL" -o "$TMP/ext.zip"

mkdir -p "$TMP/extract"
unzip -oq "$TMP/ext.zip" -d "$TMP/extract"

MANIFEST="$(find "$TMP/extract" -maxdepth 3 -name 'manifest.json' -print -quit)"
if [[ -z "$MANIFEST" ]]; then
  echo "Error: manifest.json not found in extension archive." >&2
  exit 1
fi
SRC_DIR="$(dirname "$MANIFEST")"

rm -rf "$DEST"
mkdir -p "$DEST"
cp -R "$SRC_DIR/." "$DEST/"

echo "Unpacked ${EXT_NAME} -> ${DEST}"
echo "Next: open chrome://extensions -> enable Developer mode -> Load unpacked -> select ${DEST}"
if [[ "${NO_OPEN:-0}" != "1" && "$(uname -s)" == "Darwin" ]]; then
  open "$DEST" || true
fi
