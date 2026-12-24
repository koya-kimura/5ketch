import { getLicense } from '../../shared/licenses.mjs';
import type { LibraryEntry, View } from './types';

export type Child = Node | string | number | null | undefined | false;
export type AttrValue = string | number | boolean | EventListener | null | undefined;
export type Attrs = Record<string, AttrValue>;

/**
 * Tiny hyperscript helper. Keys: class, text, html, on* handlers; others become attributes.
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    } else if (key === 'class') {
      node.className = String(value);
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (key === 'html') {
      node.innerHTML = String(value);
    } else {
      node.setAttribute(key, value === true ? '' : String(value));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'number' ? String(child) : child);
  }
  return node;
}

/** Static asset / route URL resolved against the app base (works on GitHub Pages subpaths). */
export function appUrl(path: string): string {
  return new URL(path, document.baseURI).href;
}

export function previewUrl(previewPath: string, cacheBust = false): string {
  const url = new URL(previewPath, document.baseURI);
  if (cacheBust) url.searchParams.set('t', String(Date.now()));
  return url.href;
}

export function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Thumbnail / runtime iframes are sandboxed into an opaque origin (no allow-same-origin). */
export const IFRAME_SANDBOX = 'allow-scripts allow-downloads allow-pointer-lock';

export function createSketchFrame(title: string): HTMLIFrameElement {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', IFRAME_SANDBOX);
  frame.setAttribute('allow', 'fullscreen; autoplay');
  frame.setAttribute('title', title);
  frame.className = 'preview-frame';
  return frame;
}

export function licenseInfo(id: string) {
  return getLicense(id) || { id: 'ARR', short: 'ARR', name: 'All Rights Reserved', url: null as string | null };
}

export function libDisplayName(entry: LibraryEntry): string {
  return entry.name || entry.id;
}

export function hudLibName(entry: LibraryEntry): string {
  return libDisplayName(entry).replace(/\.js$/i, '').replace(/\.min$/i, '').toUpperCase();
}

let toastEl: HTMLElement | null = null;
let toastTimer: number | null = null;

export function showToast(message: string): void {
  if (!toastEl) {
    toastEl = el('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastEl);
  }
  toastEl.textContent = message;
  toastEl.classList.add('show');
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl?.classList.remove('show');
  }, 1200);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall back below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Minimal full-screen error state (never includes local editing UI). */
export function createErrorView(message: string): View {
  const elRoot = el(
    'div',
    {},
    el(
      'header',
      { class: 'header' },
      el('div', { class: 'header-group left' }, el('a', { class: 'brand', href: '#/' }, '5KETCH')),
    ),
    el(
      'main',
      { class: 'workspace' },
      el(
        'div',
        { class: 'message-view' },
        el('div', {}, message),
        el('button', { class: 'h-btn', type: 'button', onclick: () => location.reload() }, 'RELOAD'),
        el('a', { class: 'h-btn', href: '#/' }, '← GRID'),
      ),
    ),
  );
  return { el: elRoot };
}
