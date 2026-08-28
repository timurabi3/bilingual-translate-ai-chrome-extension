// Tesseract stays the fast default. PaddleOCR is initialized only when the
// prompt line is missing or too uncertain to trust, keeping normal OCR light.
export async function recognizeCaptchaFallback({ blocks, paddleRecognize, confidenceFloor = 0.75 }) {
  const bestConfidence = Math.max(0, ...blocks.map((block) => Number(block.confidence || 0)));
  if (blocks.length && bestConfidence >= confidenceFloor) return { blocks, usedPaddle: false };
  try {
    const result = await paddleRecognize();
    if (result?.blocks?.length) return { blocks: result.blocks, usedPaddle: true };
  } catch {
    // Model download/runtime failures must not discard the lighter OCR result.
  }
  return { blocks, usedPaddle: false };
}
