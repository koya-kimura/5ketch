/** Small, dependency-free line icons shared by the public gallery/viewer and the local studio. */

type IconTag = 'path' | 'circle' | 'rect' | 'line' | 'polygon';
type IconNode = [IconTag, Record<string, string | number>];

const ICONS = {
  close: [['path', { d: 'M5 5l14 14M19 5 5 19' }]],
  settings: [
    ['path', { d: 'M12 2.5 20.2 7.25v9.5L12 21.5 3.8 16.75v-9.5z' }],
    ['circle', { cx: 12, cy: 12, r: 3.2 }],
  ],
  library: [
    ['path', { d: 'M4 5h4v15H4zM10 5h4v15h-4zM15 6l3-1 2 13-3 1z' }],
  ],
  files: [['path', { d: 'M3 6h7l2 2h9v11H3z' }]],
  meta: [
    ['path', { d: 'M6 3h9l3 3v15H6zM9 10h6M9 14h6M9 18h4' }],
  ],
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
  camera: [
    ['path', { d: 'M4 8h3l2-2h6l2 2h3v11H4z' }],
    ['circle', { cx: 12, cy: 13, r: 3.4 }],
  ],
} satisfies Record<string, IconNode[]>;

export type IconName = keyof typeof ICONS;

const NS = 'http://www.w3.org/2000/svg';

export function icon(name: IconName, size = 16, className = 'ico'): SVGSVGElement {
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
  for (const [tag, attrs] of ICONS[name]) {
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
