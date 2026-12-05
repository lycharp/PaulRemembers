/**
 * Account → Text size. Saved on this device only (like Appearance).
 * Everything in styles.css is sized in rem, so changing the page's base text
 * size makes text, icons and buttons grow together.
 *
 * Automatic: on iPhone and iPad, follows the phone's own text size
 * (Settings → Display & Brightness → Text Size, or Accessibility → Larger Text)
 * through Safari's -apple-system-body font. Other devices stay Normal.
 */
export type TextSize = 'auto' | 'normal' | 'large' | 'larger' | 'largest';

export const TEXT_SIZES: [TextSize, string, number][] = [
  ['auto', 'Automatic', 0],
  ['normal', 'Normal', 1],
  ['large', 'Large', 1.15],
  ['larger', 'Larger', 1.3],
  ['largest', 'Largest', 1.5],
];

const KEY = 'pr.textSize';
/** Bigger than this and pages stop fitting on a phone. */
const MAX = 1.5;

export function readTextSize(): TextSize {
  try {
    const t = localStorage.getItem(KEY) as TextSize | null;
    return t && TEXT_SIZES.some(([k]) => k === t) ? t : 'auto';
  } catch {
    return 'auto';
  }
}

/** How much bigger the phone's own text size is than normal (Apple's normal body text is 17px). */
function phoneScale(): number {
  if (!CSS.supports?.('font', '-apple-system-body')) return 1;
  const probe = document.createElement('span');
  probe.style.font = '-apple-system-body';
  probe.style.position = 'absolute';
  probe.style.visibility = 'hidden';
  document.body.appendChild(probe);
  const px = parseFloat(getComputedStyle(probe).fontSize) || 17;
  probe.remove();
  return Math.min(MAX, Math.max(1, px / 17));
}

export function applyTextSize(t: TextSize = readTextSize()) {
  const scale = t === 'auto' ? phoneScale() : TEXT_SIZES.find(([k]) => k === t)![2];
  document.documentElement.style.fontSize = scale === 1 ? '' : `${16 * scale}px`;
}

export function setTextSize(t: TextSize) {
  try {
    if (t === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch {
    /* storage blocked: still changes it until the app closes */
  }
  applyTextSize(t);
}

/** Apply now, and again when coming back to the app (the phone's text size may have changed). */
export function startTextSize() {
  applyTextSize();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') applyTextSize();
  });
}
