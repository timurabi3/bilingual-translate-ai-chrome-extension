// Turns an image into translated text blocks. Acquisition is deliberately
// two-tier: fetching the image bytes directly preserves full resolution, which
// matters because banner text is often small; a visible-tab capture is only a
// fallback for images the site refuses to serve to us (hotlink protection,
// CORS, auth). The capture path crops using viewport coordinates, so it is only
// valid for the top frame -- a subframe's rectangle means nothing there.
export function createOcrService({ sendOffscreen, translateUnits, fetchImage, captureVisible, resolveFrameRect }) {
  const chineseCommerceChallenge = (url) => {
    try {
      return /(?:^|\.)(?:taobao|tmall|alibaba|alipay|alicdn|aliyun)\./i.test(new URL(url).hostname);
    } catch {
      return false;
    }
  };

  return {
    async recognize({ source, sourceLang, targetLang, providerId, mode, ocrLanguageHint, sender }) {
      let image;
      let crop = null;

      if (source.kind === "img") {
        try {
          image = await fetchImage(source.url);
        } catch {
          if (sender?.frameId > 0) {
            if (!resolveFrameRect || sender?.tab?.id == null) {
              return { ok: false, error: "unsupported: frame-image-capture" };
            }
            try {
              crop = await resolveFrameRect({
                tabId: sender.tab.id,
                frameId: sender.frameId,
                rect: source.rect,
              });
            } catch {
              return { ok: false, error: "unsupported: frame-image-capture" };
            }
          } else {
            crop = source.rect;
          }
          image = await captureVisible(sender?.tab?.windowId);
        }
      } else {
        if (sender?.frameId > 0) {
          if (!resolveFrameRect || sender?.tab?.id == null) {
            return { ok: false, error: "unsupported: frame-canvas-capture" };
          }
          try {
            crop = await resolveFrameRect({
              tabId: sender.tab.id,
              frameId: sender.frameId,
              rect: source.rect,
            });
          } catch {
            return { ok: false, error: "unsupported: frame-canvas-capture" };
          }
        } else {
          crop = source.rect;
        }
        image = await captureVisible(sender?.tab?.windowId);
      }

      // Cross-origin challenge frames often omit <html lang>. Use a concrete
      // model only when CAPTCHA detection supplied an evidence-based hint;
      // manual region OCR and unrelated challenges must not be forced to Chinese.
      // The downstream translator still receives the user's original `auto`.
      const detectedLanguageHint = ocrLanguageHint
        || (chineseCommerceChallenge(sender?.tab?.url) ? "zh-CN" : null);
      const ocrLanguage = mode === "captchaPrompt"
        && (!sourceLang || sourceLang === "auto")
        && detectedLanguageHint
        ? detectedLanguageHint
        : sourceLang;
      const ocr = await sendOffscreen({
        type: "OD_OCR_RECOGNIZE",
        payload: {
          image,
          language: ocrLanguage,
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
