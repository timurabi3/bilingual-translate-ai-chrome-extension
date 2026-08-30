# Noisy Chinese CAPTCHA prompt OCR: feasibility and addon adaptation

**Audience:** Timur Oral / AITranslate maintainers

**Date:** 2026-08-29

**Scope:** Read and translate only the rasterized task description. Tile selection and submission are explicitly excluded.

**Assumptions:** The current target is the Taobao registration challenge shown in the supplied screenshots; processing must remain local in an MV3 browser extension.

## Executive answer

Yes, this prompt is readable. It is not cryptographic encryption; it is low-contrast raster text mixed with high-frequency adversarial texture. Exact recovery is probabilistic in general, because no filter can reconstruct strokes that were genuinely destroyed, but the supplied prompt does not require speculative reconstruction.

The bundled PP-OCRv6 recognition model read all four supplied captures as:

> `正好5个广告牌`

German: **„genau 5 Werbetafeln“**.

The four current preprocessing runs returned the same string at 97.51%–99.39% model confidence. A wider experimental bank of 144 crop/filter/scale variants produced more than twenty exact agreements, with a best confidence of 99.76%. This makes the string strongly supported by cross-variant agreement, not by language-model guessing.

The live failure was primarily routing, not an inability to recognize the pixels:

1. A generated `captcha-*` wrapper around only the prompt stopped the DOM search before it reached the outer nine-image grid. The UI therefore displayed the generic `译` control and used ordinary OCR instead of the noisy-line/Paddle path.
2. Cross-origin challenge frames can omit `<html lang>`. With page source set to Auto-detect, the OCR layer could receive the literal language `auto`, although its bundled models require a concrete language code.

Version 1.1.4 walks through prompt-only wrappers to the outer challenge, treats a wide raster next to a challenge instruction as a read-only CAPTCHA candidate even when the grid is opaque, hides its own control before screenshot capture, and maps auto-detected Chinese CAPTCHA OCR to the bundled `zh-CN` model only when DOM language/script or the Taobao/Alibaba host supports that inference. Candidate fallback requires both a CAPTCHA-shaped container and a human-readable image-selection instruction; manual region OCR stays a distinct, language-neutral mode. Translation still receives `auto`; no CAPTCHA tile or submit control is touched.

## Evidence and interpretation

The relevant literature supports a toolbox or ensemble, not a universal decryptor. Gao et al. extract stroke components with four directional Log-Gabor filters and explicitly describe a composable-toolbox view of CAPTCHA analysis. Their results show both feasibility and scheme dependence; their historical Taobao CAPTCHA was not this current prompt. [A Simple Generic Attack on Text Captchas, NDSS 2016](https://www.ndss-symposium.org/wp-content/uploads/2017/09/simple-generic-attack-text-captchas.pdf)

Official OpenCV documentation identifies median filtering as effective against salt-and-pepper noise and bilateral filtering as noise reduction that preserves edges better than Gaussian blur. Adaptive thresholding is useful where local foreground/background conditions vary. For dense Chinese strokes, all three must remain alternative views: aggressive morphology or blur can erase legitimate dots and short radicals. [OpenCV.js smoothing](https://docs.opencv.org/4.13.0/dd/d6a/tutorial_js_filtering.html), [OpenCV.js thresholding](https://docs.opencv.org/4.13.0/d7/dd0/tutorial_js_thresholding.html)

PaddleOCR now provides an official browser SDK, accepts multiple image inputs in one prediction call, supports Chinese PP-OCRv5/PP-OCRv6 models, and exposes recognition scores. This validates browser-side variant batching, although the addon keeps its smaller recognition-only ONNX path because the prompt crop is already known. [PaddleOCR.js SDK](https://github.com/PaddlePaddle/PaddleOCR/blob/main/paddleocr-js/packages/core/README.md)

ONNX Runtime Web officially supports in-browser WASM inference, offline operation, and local model assets. WASM supports the full ONNX operator set, while GPU backends support subsets. Its deployment guidance also covers bundled WASM/model files and CSP-restricted environments. [ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/), [deployment guidance](https://onnxruntime.ai/docs/tutorials/web/deploy.html)

Learned foreground masks are a credible future fallback only after a representative corpus exists. A multi-scale FCN ensemble outperformed winners on four of seven DIBCO competitions, but domain diversity is material. [Tensmeyer and Martinez, ICDAR 2017](https://ctensmeyer.github.io/publication/document_image_binarization_with_fully_convolutional_neural_networks/)

Color-channel plus local/global fusion is also supported as a heavier research direction. Suh et al. use four color-independent first-stage networks followed by local/global binarization and report better document/OCR metrics on their evaluated datasets. Their trained pipeline is much larger than necessary for the current extension and was not evaluated on this CAPTCHA. [Official implementation and results](https://github.com/opensuh/DocumentBinarization)

## Gap matrix

| Material claim | Evidence | Confidence | Contradiction or remaining gap | Decision |
|---|---|---:|---|---|
| The supplied prompt can be read | Four supplied captures and 144 local variants using the shipped model | Very high | One prompt is not a future-challenge corpus | Ship the routing fix; retain retry |
| The string is `正好5个广告牌` | Exact cross-variant agreement, 97.51%–99.76% confidence | Very high | Confidence is model confidence, not a calibrated CAPTCHA success probability | Display Chinese plus German so the user can judge |
| Generic splitting alone is sufficient | Research supports local patches plus full-image context | Low | Non-overlapping pieces can cut characters and lose CTC context | Do not split this short line; use full-line recognition first |
| Median/bilateral/adaptive variants can help | Official OpenCV behavior plus CAPTCHA/document research | High for operations, medium for this scheme | Strong filtering can delete Chinese strokes | Add variants only after measured failures on a real corpus |
| A learned denoiser can generalize | DIBCO/color-binarization research | Medium | Domain shift is documented; no captured Taobao corpus exists | Deferred, not justified by this successful sample |
| Browser-local inference is feasible | PaddleOCR.js and ONNX Runtime official documentation; current addon E2E | Very high | Model size/startup cost remains | Keep lazy-loaded single-thread WASM recognition |

## Implemented adaptation and verification

- Added regression coverage for a prompt-only CAPTCHA wrapper with the tile grid in an outer dialog.
- Added a read-only noisy-line OCR route for a wide challenge-description candidate when the tile subtree cannot be enumerated.
- Added conservative two-signal candidate detection and evidence-gated `auto` → `zh-CN` only at the local detected-CAPTCHA OCR boundary; provider translation retains Auto-detect.
- Kept generic manual region OCR on its own mode so it is not silently forced to Chinese.
- Updated the cross-origin browser E2E fixture to omit `lang`, use Auto-detect, and wrap the prompt separately from the grid.
- Browser E2E passed automatic and manual prompt OCR and recorded **0 tile clicks and 0 submit clicks**.
- Four supplied screenshot crops all produced `正好5个广告牌`.

## Limitations

There is no credible evidence that any single filter guarantees all future Taobao prompt designs. The present fix is justified because the shipped model already succeeds on the actual pixels and the failed live behavior was reproduced as routing defects. If future captures fail, the next evidence-based step is a measured variant ensemble (raw RGB, grayscale, median/bilateral, local threshold, directional filters) ranked by agreement and OCR confidence. A learned foreground model should be considered only after collecting a representative, privacy-safe prompt corpus with verified transcriptions.

## Claim-to-source ledger

| Claim family | Source | Publisher/author | Date | Access note |
|---|---|---|---:|---|
| Directional CAPTCHA component extraction; scheme dependence | [A Simple Generic Attack on Text Captchas](https://www.ndss-symposium.org/wp-content/uploads/2017/09/simple-generic-attack-text-captchas.pdf) | Gao et al.; Internet Society / NDSS | 2016 | Official conference PDF |
| Median, bilateral, Gaussian filtering behavior | [Smoothing Images](https://docs.opencv.org/4.13.0/dd/d6a/tutorial_js_filtering.html) | OpenCV | 2025 docs build | Official OpenCV.js documentation |
| Global, Otsu, and adaptive thresholding | [Image Thresholding](https://docs.opencv.org/4.13.0/d7/dd0/tutorial_js_thresholding.html) | OpenCV | 2025 docs build | Official OpenCV.js documentation |
| Browser Chinese OCR, image batching, PP-OCRv6 options | [PaddleOCR.js SDK](https://github.com/PaddlePaddle/PaddleOCR/blob/main/paddleocr-js/packages/core/README.md) | PaddlePaddle | accessed 2026-08-29 | First-party repository |
| Browser/offline WASM inference | [ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/) | Microsoft | accessed 2026-08-29 | Official documentation |
| Bundled WASM/model and CSP deployment | [Deploying ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/deploy.html) | Microsoft | accessed 2026-08-29 | Official documentation |
| Multi-scale learned binarization | [Document Image Binarization with FCNs](https://ctensmeyer.github.io/publication/document_image_binarization_with_fully_convolutional_neural_networks/) | Tensmeyer and Martinez; IEEE ICDAR | 2017 | Author publication page and model links |
| Color-channel and local/global learned binarization | [DocumentBinarization](https://github.com/opensuh/DocumentBinarization) | Suh et al. | 2022 paper; accessed 2026-08-29 | Authors' implementation and reported metrics |

## Search record and stop reason

Discovery covered current PaddleOCR browser support, ONNX Runtime Web/MV3 constraints, official OpenCV preprocessing, CAPTCHA-specific directional filtering, document binarization, and Chinese text restoration. Follow-up tested the actual supplied pixels rather than extrapolating from papers. Research stopped because the consequential feasibility claim has primary support, all four captures agree exactly, two reproducible routing failures explain the live symptom, and another broad search is unlikely to change the implementation decision. Future-challenge reliability remains explicitly unclaimed until a larger real corpus exists.
