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

function challengeRootFor(element) {
  const ownerDocument = element.ownerDocument;
  const explicit = element.closest?.(CHALLENGE_MARKER_SELECTOR);
  // A prompt image/canvas often carries an id such as `captcha-prompt` itself.
  // That marker identifies the graphic, not a container in which the answer
  // tiles can be found, so continue outward in that case.
  if (
    explicit &&
    explicit !== element &&
    explicit !== ownerDocument.body &&
    explicit !== ownerDocument.documentElement
  ) return explicit;
  const dialog = element.closest?.(DIALOG_SELECTOR);
  if (dialog && elementSignal(dialog)) return dialog;

  let ancestor = element.parentElement;
  for (let depth = 0; ancestor && depth < 8; depth += 1, ancestor = ancestor.parentElement) {
    if (ancestor === ownerDocument.body || ancestor === ownerDocument.documentElement) break;
    if (elementSignal(ancestor)) return ancestor;
  }
  return null;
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

export function isCaptchaPrompt(element, getStyle = globalThis.getComputedStyle) {
  if (element?.nodeType !== 1 || !isWidePrompt(element) || !hasRasterSurface(element, getStyle)) return false;
  const challengeRoot = challengeRootFor(element);
  return Boolean(challengeRoot && hasImageGridBelow(element, challengeRoot, getStyle));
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
    const challenge = challengeRootFor(graphic);
    if (challenge) challengeRoots.add(challenge);
  }

  const candidates = new Set(graphics);
  for (const challenge of challengeRoots) {
    challenge.querySelectorAll?.("div,span,[role=img],img,canvas").forEach((element) => candidates.add(element));
  }
  return [...candidates].filter((element) => isCaptchaPrompt(element, getStyle));
}
