/** Small dependency-free icons shared by the public gallery/viewer and the local studio. */

type IconTag = 'path' | 'circle' | 'rect' | 'line' | 'polygon';
type IconNode = [IconTag, Record<string, string | number>];

/** Panel category buttons keep single-kanji font glyphs. */
const GLYPHS = {
  meta: '情',
  library: '庫',
  files: '資',
  settings: '設',
} as const;

const ICONS = {
  close: [['path', { d: 'M5 5l14 14M19 5 5 19' }]],
  play: [['polygon', { points: '7,4 21,12 7,20', fill: 'currentColor', stroke: 'none' }]],
  code: [['path', { d: 'M8 6 3 12l5 6M16 6l5 6-5 6' }]],
  split: [
    ['rect', { x: 3, y: 4, width: 18, height: 16 }],
    ['line', { x1: 12, y1: 4, x2: 12, y2: 20 }],
  ],
  full: [['path', { d: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5' }]],
  plus: [['path', { d: 'M12 5v14M5 12h14' }]],
  back: [['path', { d: 'M19 12H5m0 0 6-6m-6 6 6 6' }]],
  copy: [
    ['rect', { x: 9, y: 9, width: 11, height: 11 }],
    ['path', { d: 'M5 15V5h10' }],
  ],
  trash: [
    ['path', { d: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6' }],
  ],
  reset: [
    ['path', { d: 'M4 12a8 8 0 1 0 2.3-5.7L4 8.5M4 4v4.5h4.5' }],
  ],
  edit: [
    ['path', { d: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z' }],
  ],
  upload: [
    ['path', { d: 'M12 16V4m0 0L7 9m5-5 5 5M4 20h16' }],
  ],
  external: [
    ['path', { d: 'M14 4h6v6M20 4l-9 9M10 6H4v14h14v-6' }],
  ],
  search: [
    ['circle', { cx: 11, cy: 11, r: 7 }],
    ['path', { d: 'm20 20-4-4' }],
  ],
} satisfies Record<string, IconNode[]>;

export type IconName = keyof typeof GLYPHS | keyof typeof ICONS;

const NS = 'http://www.w3.org/2000/svg';

/** Render an icon: panel categories are 1-kanji font glyphs, controls are SVG icons. */
export function icon(name: IconName, size = 16, className = 'ico'): SVGSVGElement | HTMLSpanElement {
  if (name in GLYPHS) {
    const span = document.createElement('span');
    span.className = className;
    span.setAttribute('aria-hidden', 'true');
    span.style.setProperty('--ico-size', `${size}px`);
    span.textContent = GLYPHS[name as keyof typeof GLYPHS];
    return span;
  }
  const nodes = ICONS[name as keyof typeof ICONS];
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'square');
  svg.setAttribute('stroke-linejoin', 'miter');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add(...className.split(/\s+/).filter(Boolean));
  svg.style.setProperty('--ico-size', `${size}px`);
  for (const [tag, attrs] of nodes) {
    const node = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    svg.append(node);
  }
  return svg;
}

/** Append an icon with visible text to a button/link. */
export function iconButtonContent(target: HTMLElement, name: IconName, label?: string, size = 16): void {
  target.append(icon(name, size));
  if (label) target.append(document.createTextNode(label));
}
