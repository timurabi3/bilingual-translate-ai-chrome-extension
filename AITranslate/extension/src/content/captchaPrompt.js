const CHALLENGE_MARKER_SELECTOR = [
  '[id*="captcha" i]',
  '[class*="captcha" i]',
  '[id*="verify" i]',
  '[class*="verify" i]',
  '[id*="challenge" i]',
  '[class*="challenge" i]',
  '[id*="baxia" i]',
  '[class*="baxia" i]',
  '[id*="geetest" i]',
  '[class*="geetest" i]',
].join(",");
const DIALOG_SELECTOR = '[role="dialog"],[aria-modal="true"]';

// Match the instruction around the raster prompt, not the answer inside it.
// Taobao changes generated class names frequently, while these surrounding
// sentences remain understandable in the original page or after translation.
const CHALLENGE_INSTRUCTION =
  /(?:验证码|请选择|符合描述|没有新的图片|captcha|verification|select\s+all\s+(?:the\s+)?images|images?\s+that\s+match|bilder.{0,40}beschreibung|keine\s+neuen\s+bilder)/i;
// Candidate fallback is intentionally stricter than root discovery. A class
// such as `challenge-card` is common on ordinary pages, so an opaque-grid
// prompt needs both a CAPTCHA-shaped container and human-readable instructions.
const HUMAN_CHALLENGE_INSTRUCTION =
  /(?:请选择.{0,40}(?:图片|图像)|(?:图片|图像).{0,40}符合描述|没有新的图片|select\s+all\s+(?:the\s+)?images|images?\s+that\s+match|bilder.{0,40}beschreibung|keine\s+neuen\s+bilder)/i;

function elementSignal(element) {
  const attributes = [
    element.id,
    element.className,
    element.getAttribute?.("role"),
    element.getAttribute?.("aria-label"),
    element.getAttribute?.("title"),
  ]
    .filter((value) => typeof value === "string")
    .join(" ");
  const text = String(element.textContent || "").slice(0, 4000);
  return CHALLENGE_INSTRUCTION.test(`${attributes} ${text}`);
}

function instructionSignal(element) {
  const accessibleText = [
    element.getAttribute?.("aria-label"),
    element.getAttribute?.("title"),
    element.textContent,
  ]
    .filter((value) => typeof value === "string")
    .join(" ")
    .slice(0, 4000);
  return HUMAN_CHALLENGE_INSTRUCTION.test(accessibleText);
}

function challengeRootsFor(element) {
  const ownerDocument = element.ownerDocument;
  const roots = [];
  const seen = new Set();
  const add = (candidate) => {
    if (
      !candidate ||
      candidate === element ||
      candidate === ownerDocument.body ||
      candidate === ownerDocument.documentElement ||
      seen.has(candidate)
    ) return;
    seen.add(candidate);
    roots.push(candidate);
  };

  // Generated CAPTCHA markup commonly puts a marker on a prompt-only wrapper
  // while the answer grid lives in a larger dialog. The closest marker is a
  // useful candidate, but it must not stop the outward search: only a root
  // that actually contains the grid can prove that this wide raster is the
  // challenge description rather than an ordinary banner.
  let ancestor = element.parentElement;
  for (let depth = 0; ancestor && depth < 8; depth += 1, ancestor = ancestor.parentElement) {
    if (ancestor === ownerDocument.body || ancestor === ownerDocument.documentElement) break;
    if (
      ancestor.matches?.(CHALLENGE_MARKER_SELECTOR) ||
      (ancestor.matches?.(DIALOG_SELECTOR) && elementSignal(ancestor)) ||
      elementSignal(ancestor)
    ) add(ancestor);
  }
  return roots;
}

function isWidePrompt(element) {
  const rect = element.getBoundingClientRect();
  return (
    rect.width >= 220 &&
    rect.height >= 28 &&
    rect.height <= 180 &&
    rect.width / Math.max(rect.height, 1) >= 2.4
  );
}

function hasRasterSurface(element, getStyle) {
  if (element.matches?.("img,canvas,[role=img]")) return true;
  try {
    return getStyle(element).backgroundImage !== "none";
  } catch {
    return false;
  }
}

function hasImageGridBelow(prompt, challengeRoot, getStyle) {
  const promptRect = prompt.getBoundingClientRect();
  let tiles = 0;
  for (const element of challengeRoot.querySelectorAll("img,canvas,[role=img],div,span")) {
    if (element === prompt || !hasRasterSurface(element, getStyle)) continue;
    const rect = element.getBoundingClientRect();
    const aspect = rect.width / Math.max(rect.height, 1);
    const belowPrompt = rect.top >= promptRect.bottom - 4 && rect.top <= promptRect.bottom + 1200;
    if (belowPrompt && rect.width >= 70 && rect.height >= 70 && aspect >= 0.55 && aspect <= 1.8) {
      tiles += 1;
      if (tiles >= 6) return true;
    }
  }
  return false;
}

export function isCaptchaPromptCandidate(element, getStyle = globalThis.getComputedStyle) {
  if (element?.nodeType !== 1 || !isWidePrompt(element) || !hasRasterSurface(element, getStyle)) return false;
  const roots = challengeRootsFor(element);
  const hasInstruction = roots.some((root) => instructionSignal(root));
  const hasChallengeContainer = roots.some((root) =>
    root.matches?.(`${CHALLENGE_MARKER_SELECTOR},${DIALOG_SELECTOR}`)
  );
  return hasInstruction && hasChallengeContainer;
}

export function captchaPromptLanguageHint(element) {
  if (!element?.ownerDocument) return null;
  const roots = challengeRootsFor(element);
  const declaredLanguage = element.closest?.("[lang]")?.getAttribute("lang")
    || roots.map((root) => root.getAttribute?.("lang")).find(Boolean);
  if (/^zh(?:-|$)/i.test(String(declaredLanguage || ""))) return "zh-CN";
  const visibleContext = roots.map((root) => String(root.textContent || "")).join(" ");
  if (/[\u3400-\u9fff]/u.test(visibleContext)) return "zh-CN";

  // Translation mode can temporarily leave only the translated instruction in
  // textContent. Limit the host fallback to the Chinese commerce/challenge
  // family instead of assuming every CAPTCHA in every language is Chinese.
  const hostname = String(element.ownerDocument.location?.hostname || "");
  if (/(?:^|\.)(?:taobao|tmall|alibaba|alipay|alicdn|aliyun)\./i.test(hostname)) return "zh-CN";
  return null;
}

export function isCaptchaPrompt(element, getStyle = globalThis.getComputedStyle) {
  if (!isCaptchaPromptCandidate(element, getStyle)) return false;
  return challengeRootsFor(element).some((root) => hasImageGridBelow(element, root, getStyle));
}

// CSS-background prompts are invisible to an img/canvas query. Limit the more
// expensive style inspection to challenge-shaped roots so normal storefront
// pages do not pay for getComputedStyle() on every div.
export function findCaptchaPrompts(root = document, getStyle = globalThis.getComputedStyle) {
  const scope = root.querySelectorAll ? root : document;
  const graphics = [
    ...(scope.matches?.("img,canvas,[role=img]") ? [scope] : []),
    ...scope.querySelectorAll("img,canvas,[role=img]"),
  ];
  const challengeRoots = new Set();

  if (
    scope.nodeType === 1 &&
    (scope.matches?.(CHALLENGE_MARKER_SELECTOR) || (scope.matches?.(DIALOG_SELECTOR) && elementSignal(scope)))
  ) {
    challengeRoots.add(scope);
  }
  scope.querySelectorAll(CHALLENGE_MARKER_SELECTOR).forEach((element) => challengeRoots.add(element));
  scope
    .querySelectorAll(DIALOG_SELECTOR)
    .forEach((element) => elementSignal(element) && challengeRoots.add(element));
  for (const graphic of graphics) {
    challengeRootsFor(graphic).forEach((challenge) => challengeRoots.add(challenge));
  }

  const candidates = new Set(graphics);
  for (const challenge of challengeRoots) {
    challenge.querySelectorAll?.("div,span,[role=img],img,canvas").forEach((element) => candidates.add(element));
  }
  return [...candidates].filter((element) => isCaptchaPrompt(element, getStyle));
}
