/**
 * In-page UI audit, run with page.evaluate(uiAudit):
 * - contrast: visible text whose WCAG contrast against its (alpha-blended) background is below
 *   4.5:1, or 3:1 for large text (>= 24px, or >= 18.66px bold). Disabled controls are exempt (WCAG 1.4.3).
 * - overflow: the page scrolls horizontally, and which elements stick out past the viewport.
 * - focus: focusable elements whose focus outline is removed with no ring/box-shadow replacement.
 */
export async function uiAudit() {
  // Measure settled colours: wait for running CSS transitions (theme switch, hover) to finish.
  await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)));
  const parse = (c) => {
    const m = c && c.match(/rgba?\(([^)]+)\)/);
    if (!m) {
      const o = c && c.match(/oklch\(([\d.]+)%? ([\d.]+) ([\d.]+)(?: \/ ([\d.]+%?))?\)/);
      if (o) return null; // handled by canvas conversion below
      return null;
    }
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const toRgba = (c) => {
    const direct = parse(c);
    if (direct) return direct;
    if (!c || c === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = '#000';
    canvas.fillStyle = c;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    return { r, g, b, a: a / 255 };
  };
  const blend = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: 1,
  });
  const lum = ({ r, g, b }) => {
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => {
    const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
  };
  const bgOf = (el) => {
    const layers = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const c = toRgba(getComputedStyle(n).backgroundColor);
      if (c.a > 0) layers.push(c);
      if (c.a >= 1) break;
    }
    let bg = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = layers.length - 1; i >= 0; i -= 1) bg = blend(layers[i], bg);
    return bg;
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.1;
  };
  const label = (el) =>
    `${el.tagName.toLowerCase()}${el.dataset.testid ? `[${el.dataset.testid}]` : ''} "${(el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 50)}"`;

  const contrast = [];
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || seen.has(el) || !visible(el)) continue;
    seen.add(el);
    if (el.closest('[disabled],[aria-disabled="true"],[aria-hidden="true"]')) continue;
    if (el.closest('mark')) {
      // highlighted quotes: checked against the mark's own background
    }
    const s = getComputedStyle(el);
    const fg = toRgba(s.color);
    const bg = bgOf(el);
    const fgOnBg = blend(fg, bg);
    const size = parseFloat(s.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
    const r = ratio(fgOnBg, bg);
    if (r < (large ? 3 : 4.5)) contrast.push({ el: label(el), ratio: Math.round(r * 100) / 100, color: s.color, cls: el.className?.baseVal ?? el.className });
  }
  // placeholders
  for (const el of document.querySelectorAll('input[placeholder],textarea[placeholder]')) {
    if (!visible(el) || el.value) continue;
    const s = getComputedStyle(el, '::placeholder');
    const r = ratio(blend(toRgba(s.color), bgOf(el)), bgOf(el));
    if (r < 4.5) contrast.push({ el: `${label(el)} placeholder`, ratio: Math.round(r * 100) / 100, color: s.color });
  }

  const vw = document.documentElement.clientWidth;
  const overflow = {
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: vw,
    offenders: [...document.querySelectorAll('body *')]
      .filter((el) => visible(el) && el.getBoundingClientRect().right > vw + 1 && !el.closest('[data-allow-overflow]'))
      .filter((el) => {
        // only report the outermost offender inside a non-scrolling ancestor
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
          const ox = getComputedStyle(p).overflowX;
          if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') return false;
        }
        return true;
      })
      .slice(0, 10)
      .map(label),
  };

  const focus = [];
  for (const el of document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])')) {
    if (!visible(el) || el.disabled) continue;
    const cls = typeof el.className === 'string' ? el.className : '';
    if (/(^|\s)(focus:)?outline-none/.test(cls) && !/focus(-visible)?:(ring|border|shadow|outline-)/.test(cls)) focus.push(label(el));
  }

  return { contrast, overflow, focus };
}
