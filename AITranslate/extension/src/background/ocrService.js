// Turns an image into translated text blocks. Acquisition is deliberately
// two-tier: fetching the image bytes directly preserves full resolution, which
// matters because banner text is often small; a visible-tab capture is only a
// fallback for images the site refuses to serve to us (hotlink protection,
// CORS, auth). The capture path crops using viewport coordinates, so it is only
// valid for the top frame -- a subframe's rectangle means nothing there.
export function createOcrService({ sendOffscreen, translateUnits, fetchImage, captureVisible }) {
  return {
    async recognize({ source, sourceLang, targetLang, providerId, mode, sender }) {
      let image;
      let crop = null;

      if (source.kind === "img") {
        try {
          image = await fetchImage(source.url);
        } catch {
          // Cropping a subframe image out of the top-frame screenshot would cut
          // the wrong pixels. Report it unsupported rather than OCR garbage.
          if (sender?.frameId > 0) {
            return { ok: false, error: "unsupported: frame-image-capture" };
          }
          image = await captureVisible(sender?.tab?.windowId);
          crop = source.rect;
        }
      } else {
        if (sender?.frameId > 0) {
          return { ok: false, error: "unsupported: frame-canvas-capture" };
        }
        image = await captureVisible(sender?.tab?.windowId);
        crop = source.rect;
      }

      const ocr = await sendOffscreen({
        type: "OD_OCR_RECOGNIZE",
        payload: {
          image,
          language: sourceLang,
          crop,
          devicePixelRatio: source.devicePixelRatio || 1,
          mode,
        },
      });
      if (!ocr?.ok) return { ok: false, error: ocr?.error || "OCR failed" };

      const units = ocr.blocks.map((block, index) => ({ id: `ocr-${index}`, text: block.text }));
      const translated = await translateUnits({ units, sourceLang, targetLang, providerId });
      return {
        ok: true,
        imageWidth: ocr.imageWidth,
        imageHeight: ocr.imageHeight,
        // A block that failed to translate keeps its error instead of being
        // dropped, so the UI can show what it could not do.
        blocks: ocr.blocks.map((block, index) => ({
          ...block,
          translatedText: translated[index]?.ok ? translated[index].text : null,
          error: translated[index]?.ok ? null : translated[index]?.error,
        })),
      };
    },
  };
}
