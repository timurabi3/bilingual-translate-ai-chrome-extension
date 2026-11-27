# Handoff — 41_AITranslate (Bilingual Translate v1.1.4)

_Last updated: 2026-11-27_

## Verified in This Pass (Windows, v1.1.4)

1. **Windows native esbuild / test runtime installed safely**
   - Ran `npm.cmd install --no-audit --no-fund` inside `AITranslate/extension/` (avoiding `npm ci`).
   - `@esbuild/win32-x64` is installed; `package-lock.json` remained unchanged.
   - Verified `AITranslate/extension/node_modules/.cache/aitranslate-paddle/` intact before and after:
     - `PP-OCRv6_rec_small.onnx` — `21,234,383` bytes (`SHA-256: 6f327246b50388f3c176ae304bd95767ea6dc0c9ae92153ef8cbe210b3c14884`)
     - `ppocrv6_dict.txt` — `74,947` bytes (`SHA-256: b5f2bfe2bdd9448429e3e82b51c789775d9b42f2403d082b00662eb77e401c5d`)

2. **Build system & `buildTargets.test.js` fixed**
   - Refactored `AITranslate/extension/build.js` to export `buildTarget(target, options)` with `EXT_ROOT`-relative path resolution while preserving direct CLI invocation (`node build.js --target=chrome|safari`).
   - Updated `AITranslate/extension/tests/build/buildTargets.test.js` to test the real `dist/chrome` and `dist/safari` targets (manifest rewrites, Safari stripping of `offscreen` + `world: "MAIN"`, IIFE bundling, `browser` global shim behavior in `vm` sandboxes, stripped `type="module"` HTML, and bundled OCR/icon/locale assets).

3. **Cross-platform Chrome Web Store packager**
   - Added zero-dependency `AITranslate/extension/scripts/package.mjs` and updated `package.json` `"package"` script (`npm run build:chrome && node scripts/package.mjs`).
   - Produces PKZIP-compliant archive with forward-slash paths, Unix 0644 permissions, and dotfiles excluded on Windows, macOS, and Linux.

4. **Chrome Web Store compliance & GitHub Pages docs aligned**
   - Updated `docs/PRIVACY.md` to disclose all 4 manifest permissions (`storage`, `offscreen`, `webNavigation`, `<all_urls>`), all 15 built-in provider presets (including Google Gemini, Kimi/Moonshot, MiniMax, Zhipu GLM/Z.ai, Custom), and 100% local on-device Tesseract.js WASM + PaddleOCR `PP-OCRv6` ONNX image/OCR processing.
   - Updated `docs/index.html` with all 15 providers, all 4 permissions, `Alt+Shift+A` region/CAPTCHA OCR, and clean links to `privacy.html`.
   - Added `docs/privacy.html` (styled HTML privacy page mirroring `docs/PRIVACY.md`) and `docs/.nojekyll` (deterministic static serving on GitHub Pages with no Jekyll link rewrite breakage).
   - Updated `docs/store/listing.md` from `v1.1.1` to `v1.1.4`, added `Alt+Shift+A` (`read-image-region`), expanded `offscreen` & Data-usage disclosures to include local WASM/ONNX OCR and all 15 providers, and flagged the single remaining GitHub Pages base URL placeholder.

5. **Hub docs refreshed from stale `v0.2.0` (`2026-08-18`) to `v1.1.4`**
   - Updated `README.md`, `OPEN_TASKS.md`, `PROJECT_CONTEXT.md`, and `CHROME.md`.

6. **Exact verification outputs (`AITranslate/extension/`)**
   - `npm.cmd test`: **42/42 test files passed, 262/262 tests passed** (4.21s), including `tests/build/buildTargets.test.js` (8/8).
   - `npm.cmd run build:chrome`: succeeded (33ms) → `dist/chrome/`.
   - `npm.cmd run build:safari`: succeeded (44ms) → `dist/safari/`.
   - `npm.cmd run package`: succeeded → `dist/bilingual-translate-1.1.4.zip` (**47 files, 39.80 MB / 41,729,703 bytes**), validated via `.NET ZipFile` (`manifest.json` at root, `ocr/paddle/PP-OCRv6_rec_small.onnx` present, `0` backslash entries, `0` dotfile entries).

---

## Awaits Timur (Manual / External Actions)

1. **Commit & push to GitHub (`origin` = `https://github.com/timurabi3/bilingual-translate.git`)**
   - Local `main` is **74 commits ahead** of `origin/main`, plus the new local working-tree changes from this pass. Nothing was pushed.
   - Note: `HANDOFF.md` is not yet listed in `41_AITranslate/.gitignore` (unlike `AGENTS.md`, `PROJECT_CONTEXT.md`, `OPEN_TASKS.md`, `CHROME.md`, etc.). Decide whether to add `HANDOFF.md` to `.gitignore` before committing/pushing so local hub handoff notes stay out of the public repo.
   - Also decide whether `AITranslate/chrome-dist/` (currently untracked in git status) should stay local/gitignored or be removed later.

2. **Enable GitHub Pages**
   - In GitHub repository **Settings → Pages**, set source to branch `main`, folder `/docs`.
   - Load the published site (expected `https://timurabi3.github.io/bilingual-translate/` and `https://timurabi3.github.io/bilingual-translate/privacy.html`) and verify HTTP 200.
   - Paste the verified base URL into the single remaining placeholder block in `docs/store/listing.md` and into the Chrome Web Store dashboard.

3. **Submit to Chrome Web Store**
   - Upload `AITranslate/extension/dist/bilingual-translate-1.1.4.zip`.
   - Copy listing text, permission justifications, and privacy disclosures from `docs/store/listing.md`.

4. **Safari Xcode `.app` wrapper (Phase 2, macOS only)**
   - `AITranslate/extension/dist/safari/` builds cleanly and passes all build-target tests, but the native wrapper `AITranslate/Bilingual Translate.app/` is from an earlier build and must be regenerated on macOS with Xcode (`xcrun safari-web-extension-converter`) if Safari distribution is pursued.

5. **Legacy folder cleanup (optional)**
   - `AITranslate/extension-dist/` and `AITranslate/chrome-dist/` were left untouched per preservation rules. Keep until Timur explicitly orders removal.

---

## Next Agent Quick Notes
- Always use `npm install` (on Windows: `npm.cmd install`) inside `AITranslate/extension/` — **never `npm ci`** — to preserve the 21 MB cached PaddleOCR ONNX model in `node_modules/.cache/aitranslate-paddle/`.
- Never touch files outside `41_AITranslate` when working in this standalone git repo.
