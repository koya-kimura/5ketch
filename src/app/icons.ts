/** Single-kanji font glyphs shared by the public gallery/viewer and the local studio. */

const GLYPHS = {
  close: '閉',
  settings: '設',
  library: '庫',
  files: '資',
  meta: '情',
  play: '再',
  code: '文',
  split: '分',
  full: '全',
  plus: '加',
  back: '戻',
  copy: '写',
  trash: '削',
  reset: '復',
  edit: '編',
  upload: '送',
  external: '外',
  search: '検',
  capture: '撮',
} as const;

export type IconName = keyof typeof GLYPHS;

/** Render an icon as a font glyph (one kanji character). */
export function icon(name: IconName, size = 16, className = 'ico'): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = className;
  span.setAttribute('aria-hidden', 'true');
  span.style.setProperty('--ico-size', `${size}px`);
  span.textContent = GLYPHS[name];
  return span;
}

/** Append an icon with visible text to a button/link. */
export function iconButtonContent(target: HTMLElement, name: IconName, label?: string, size = 16): void {
  target.append(icon(name, size));
  if (label) target.append(document.createTextNode(label));
}
