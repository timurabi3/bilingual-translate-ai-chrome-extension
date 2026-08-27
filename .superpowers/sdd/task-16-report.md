# Task 16 release report — Bilingual Translate 1.1.0

## Release metadata

- `AITranslate/extension/manifest.json`: `1.1.0`
- `AITranslate/extension/package.json`: `1.1.0`
- `AITranslate/extension/package-lock.json` root package metadata: `1.1.0`
- Popup footer is populated from `browser.runtime.getManifest().version`; its HTML
  no longer contains a stale hard-coded version.
- Package script writes `bilingual-translate-1.1.0.zip`.

## Documented, verified scope

- Existing profiles migrate once to Translation mode; later display-mode choices
  persist.
- The UI contains a 194-language catalog; availability is provider-specific.
- Built-in presets include Gemini, Kimi (Moonshot), MiniMax, Zhipu GLM (Z.ai),
  and a custom OpenAI-compatible endpoint, alongside the existing providers.
- Dynamic coverage includes matching frames, existing/future open shadow roots,
  enabled semantic attributes (`alt`, `title`, `aria-label`, `placeholder`), and
  SVG text.
- Chinese image/canvas OCR is local and on demand. Results use a popover, with an
  explicit per-image overlay option and a compact history/failure panel.
- Closed shadow roots and low-confidence OCR are reported as unsupported; they are
  not claimed translated. OCR image bytes are not logged or persisted.

## Release gate

All commands were run from the checkout
`/Users/timur_Abi/All Codex Ai Projects/41_AITranslate/addon-logo-naming-publish-f3d3b5`.

- `cd AITranslate/extension && npm install --package-lock-only --ignore-scripts`: passed.
- `npm test -- --reporter=dot`: passed, 221/221 tests in 35 files.
- `npm run build:chrome`: passed.
- `npm run build:safari`: passed.
- `npm run package`: passed; Chrome build and ZIP creation completed.
- `cd ../e2e && npm test`: passed twice in deterministic real Chrome.
  Each run reported 24/24 eligible units injected, 0 failed, 2 OCR successes,
  15 provider presets, and 1 explicit `closed-shadow-root` unsupported record.
  The second run also reported clickable replacement behavior and OCR results for
  both image and canvas fixtures.
- `npm run audit:self-test`: passed; 7 injected, 0 failed, 1 explicit
  `closed-shadow-root` unsupported record.

## Package verification

- Archive: `/Users/timur_Abi/All Codex Ai Projects/41_AITranslate/addon-logo-naming-publish-f3d3b5/AITranslate/extension/dist/bilingual-translate-1.1.0.zip`
- Size: 16,182,464 bytes.
- Archive manifest version: `1.1.0`.
- Local OCR entries present: `ocr/worker.min.js`; six `ocr/core/tesseract-core*.wasm.js`
  assets; `ocr/lang/eng.traineddata.gz`; `ocr/lang/chi_sim.traineddata.gz`; and
  `ocr/lang/chi_tra.traineddata.gz`.
- Archive contains no `node_modules`, `dev`, or `.git` entries.
- Secret scan (the requested `sk-...` and quoted `api_key` patterns, excluding
  `node_modules` and `dist`): no matches. No credential values were printed.

## Deployment boundary and commit

Registered Chrome deployment, backup, reload, and user-browser Taobao verification
were intentionally not run in this task; those actions remain with the parent task
after review.

The release commit is created with message:

`release: prepare Bilingual Translate 1.1.0`

The commit ID and final post-commit `git status --short --branch` are recorded in
the parent-task handoff. Pre-existing untracked `.baton/` and `HANDOFF.md` were not
staged or modified.
