# Translating noisy Chinese CAPTCHA prompts in AITranslate

**Date:** 2026-08-29

**Scope:** Read and translate only the rasterized instruction. The extension never selects CAPTCHA tiles or submits the challenge.

## Result

The four supplied captures contain the same Chinese instruction:

> `正好5个广告牌`

German: **„genau 5 Werbetafeln“**.

English: **“exactly 5 billboards.”**

This is not cryptographic encryption. It is low-contrast raster text mixed with high-frequency visual noise. OCR can recover it probabilistically when enough character strokes remain, but no method can guarantee recovery after the source has actually destroyed those strokes.

The addon’s bundled PP-OCRv6 recognizer read all four captures as the exact same string. Confidence ranged from **97.51% to 99.39%** using the addon’s existing preprocessing. A 144-variant experiment—different crops, scales, color channels, and filters—produced more than twenty exact agreements; the best result scored **99.76%**.

## Why the live addon failed

The pixels were not the blocker. Two routing defects prevented the working recognizer from being used:

1. The challenge placed the text image in a generated `captcha-*` wrapper while the image grid lived farther up the DOM. Detection stopped at the inner wrapper, failed to find the grid, and sent the image through generic OCR instead of the CAPTCHA prompt route.
2. The cross-origin challenge frame can omit `<html lang>`. With source language set to Auto-detect, the local OCR layer received `auto`, although the bundled recognition models require a concrete language.

AITranslate 1.1.4 now walks through nested prompt wrappers to the complete challenge and accepts a wide raster beside a challenge instruction as a read-only prompt candidate even when the tile DOM is opaque. Candidate fallback requires two independent signals—a challenge/dialog container and a human-readable image-selection instruction—so an ordinary `challenge-*` card is not enough. Auto-detect is mapped to the local Chinese OCR model only when the prompt context, a local `lang` declaration, or the Taobao/Alibaba host supports that inference. Translation itself still uses Auto-detect. The code does not click tiles or the submit button.

## What published work says

There is no universal “decrypt CAPTCHA text” filter. The defensible approach is an ensemble of alternative image views, followed by OCR agreement and confidence ranking:

- Gao et al. used four directional Log-Gabor filters to recover character components from noisy text CAPTCHAs. Their success varied substantially by scheme, demonstrating both feasibility and the absence of a universal guarantee. [NDSS paper](https://www.ndss-symposium.org/wp-content/uploads/2017/09/simple-generic-attack-text-captchas.pdf)
- Official OpenCV guidance supports median filtering for impulse noise, bilateral filtering for edge-preserving denoising, and adaptive thresholding for varying local foreground/background levels. These must be alternatives rather than a single destructive chain because aggressive filtering can erase short Chinese strokes. [Smoothing](https://docs.opencv.org/4.13.0/dd/d6a/tutorial_js_filtering.html) and [thresholding](https://docs.opencv.org/4.13.0/d7/dd0/tutorial_js_thresholding.html)
- PaddleOCR’s official browser SDK supports Chinese PP-OCR models, batched image inputs, and recognition scores, so a future multi-variant browser ensemble is technically practical. [PaddleOCR.js](https://github.com/PaddlePaddle/PaddleOCR/blob/main/paddleocr-js/packages/core/README.md)
- ONNX Runtime Web supports local WASM inference and bundled model assets, matching the addon’s offline/private recognition design. [Browser inference](https://onnxruntime.ai/docs/tutorials/web/) and [deployment](https://onnxruntime.ai/docs/tutorials/web/deploy.html)
- Learned document-binarization networks are credible only after collecting a representative corpus. Multi-scale FCN work performed strongly on several DIBCO benchmarks, but domain shift remains a real limitation. [Tensmeyer and Martinez](https://ctensmeyer.github.io/publication/document_image_binarization_with_fully_convolutional_neural_networks/)

## Should the line be split into smaller pieces?

Not as the first method. Blind non-overlapping chunks can cut Chinese characters and remove the sequence context needed by CTC recognition. If future prompts require tiling, pieces should overlap and be evaluated alongside the full line; results should then be fused by text agreement and confidence. For the supplied line, full-line OCR already succeeds, so adding a heavier filter or reconstruction pipeline would increase complexity and regression risk without improving the result.

## Verification

- Four supplied screenshots: exact result `正好5个广告牌` in every case.
- Regression coverage includes an inner prompt wrapper with the grid in the outer dialog.
- Regression coverage rejects generic challenge-named cards and keeps manual region OCR language-neutral.
- Cross-origin browser E2E omits `lang` and uses Auto-detect.
- Automatic and manual prompt reading passed.
- Recorded CAPTCHA interactions: **0 tile clicks, 0 submit clicks**.
- Chrome and Safari production builds completed successfully.

## Remaining limit

This proves the supplied prompt and fixes the reproduced live routing problem. It does not claim 100% success on every future Taobao design. If a future real capture fails, the next evidence-based change is a measured variant bank—raw RGB, grayscale, median/bilateral, adaptive threshold, and directional views—ranked by cross-variant agreement. A learned denoiser is justified only after a sufficiently varied, verified prompt corpus exists.
