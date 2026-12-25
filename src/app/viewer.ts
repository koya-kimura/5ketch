import { buildReadOnlyCode } from './code-view';
import { fetchSketchCode } from './data';
import { Drawer } from './drawer';
import { icon } from './icons';
import { buildThemePanel } from './theme';
import { createSketchFrame, el, licenseInfo, previewUrl, showToast } from './util';
import type { SketchSummary, View } from './types';

export interface ViewerOptions {
  sketch: SketchSummary | null;
  local?: boolean;
  onCaptureThumbnail?: (frame: HTMLIFrameElement) => Promise<void> | void;
}

export function mountViewer({ sketch, local = false, onCaptureThumbnail }: ViewerOptions): View {
  const drawer = new Drawer();
  const setBtn = el(
    'button',
    { class: 'h-btn icon-btn', type: 'button', title: 'Settings', 'aria-label': 'Settings', 'data-drawer': 'set' },
    icon('settings', 18),
  );
  setBtn.addEventListener('click', () => drawer.toggle('set', 'SETTINGS', buildThemePanel));
  drawer.onChange = (name) => setBtn.classList.toggle('active', name === 'set');

  if (!sketch) {
    const back = el(
      'a',
      { class: 'h-btn icon-btn', href: '#/', title: 'Back to gallery', 'aria-label': 'Back to gallery' },
      icon('back', 18),
    );
    const header = el(
      'header',
      { class: 'header' },
      el('div', { class: 'header-group left' }, back, el('span', { class: 'header-title' }, 'NOT FOUND')),
      el('div', { class: 'header-group right' }, setBtn),
    );
    const body = el(
      'div',
      { class: 'message-view' },
      el('div', {}, 'NO SUCH SKETCH'),
      el('a', { class: 'h-btn icon-btn', href: '#/', title: 'Back to gallery', 'aria-label': 'Back to gallery' }, icon('back', 18)),
    );
    return {
      el: el('div', {}, header, el('main', { class: 'workspace' }, body), drawer.el),
      destroy: () => drawer.destroy(),
    };
  }

  const current = sketch;
  const license = licenseInfo(current.license);

  const left = el(
    'div',
    { class: 'header-group left' },
    el(
      'a',
      { class: 'h-btn icon-btn', href: '#/', title: 'Back to gallery', 'aria-label': 'Back to gallery' },
      icon('back', 18),
    ),
    el('span', { class: 'header-title', title: current.title }, current.title),
  );

  const right = el('div', { class: 'header-group right' });

  let codeOpen = false;
  let codePanel: HTMLElement | null = null;
  let codeBody: HTMLElement | null = null;
  let codeTabs: HTMLElement | null = null;
  let activeCodeFile = current.files[0] ?? 'sketch.js';
  let codeRequest = 0;
  const codeCache = new Map<string, string>();

  function renderCodeTabs(): void {
    if (!codeTabs) return;
    codeTabs.replaceChildren();
    for (const file of current.files) {
      const tab = el(
        'button',
        {
          class: `ro-tab${file === activeCodeFile ? ' active' : ''}`,
          type: 'button',
          role: 'tab',
          'aria-selected': String(file === activeCodeFile),
          title: file,
        },
        file,
      );
      tab.addEventListener('click', () => void selectCodeFile(file));
      codeTabs.append(tab);
    }
  }

  async function selectCodeFile(name: string): Promise<void> {
    if (!codeBody) return;
    activeCodeFile = name;
    renderCodeTabs();
    codeRequest += 1;
    const requestId = codeRequest;
    const body = codeBody;
    body.replaceChildren(el('div', { class: 'code-note' }, 'LOADING'));
    try {
      let code = codeCache.get(name);
      if (code === undefined) {
        code = await fetchSketchCode(current.id, name);
        codeCache.set(name, code);
      }
      if (requestId !== codeRequest) return;
      body.replaceChildren(buildReadOnlyCode(code));
    } catch {
      if (requestId !== codeRequest) return;
      body.replaceChildren(el('div', { class: 'code-note' }, 'ERR'));
    }
  }

  function openCodePanel(): void {
    codeTabs = el('div', { class: 'code-panel-tabs', role: 'tablist', 'aria-label': 'Files' });
    codeBody = el('div', { class: 'code-body' });
    const closeBtn = el(
      'button',
      { class: 'code-panel-close', type: 'button', title: 'Close code', 'aria-label': 'Close code', onclick: () => toggleCode(false) },
      icon('close', 18),
    );
    codePanel = el(
      'aside',
      { class: 'code-panel', 'aria-label': 'Source code (read-only)' },
      el(
        'div',
        { class: 'code-panel-header' },
        codeTabs,
        el('span', { class: 'ro-tag', title: 'Read-only' }, 'RO'),
        closeBtn,
      ),
      codeBody,
    );
    viewEl.append(codePanel);
    void selectCodeFile(activeCodeFile);
  }

  function closeCodePanel(): void {
    codeRequest += 1;
    codePanel?.remove();
    codePanel = null;
    codeBody = null;
    codeTabs = null;
  }

  let codeBtn: HTMLButtonElement | null = null;
  function toggleCode(next?: boolean): void {
    const wanted = next ?? !codeOpen;
    if (wanted === codeOpen) return;
    codeOpen = wanted;
    codeBtn?.classList.toggle('active', codeOpen);
    if (codeOpen) openCodePanel();
    else closeCodePanel();
  }

  if (current.showCode) {
    codeBtn = el(
      'button',
      {
        class: 'h-btn icon-btn accent-outline',
        type: 'button',
        title: 'View source (read-only)',
        'aria-label': 'View source (read-only)',
        'aria-pressed': 'false',
      },
      icon('code', 18),
    );
    codeBtn.addEventListener('click', () => toggleCode());
    right.append(codeBtn);
  }

  if (local) {
    right.append(
      el(
        'a',
        {
          class: 'h-btn icon-btn accent-outline',
          href: `#/edit/${encodeURIComponent(current.id)}`,
          title: 'Open in editor',
          'aria-label': 'Open in editor',
        },
        icon('edit', 18),
      ),
    );
  }

  let captureBtn: HTMLButtonElement | null = null;
  if (local && onCaptureThumbnail) {
    captureBtn = el(
      'button',
      {
        class: 'h-btn icon-btn',
        type: 'button',
        title: 'Capture thumbnail (Cmd/Ctrl+Alt+T)',
        'aria-label': 'Capture thumbnail',
      },
      icon('capture', 18),
    );
    captureBtn.addEventListener('click', () => void captureThumb());
    right.append(captureBtn);
  }

  const fullBtn = el(
    'button',
    { class: 'h-btn icon-btn', type: 'button', title: 'Fullscreen', 'aria-label': 'Fullscreen' },
    icon('full', 18),
  );
  right.append(fullBtn);
  right.append(setBtn);

  if (license.url) {
    right.append(
      el(
        'a',
        {
          class: 'license-badge',
          href: license.url,
          target: '_blank',
          rel: 'noopener noreferrer',
          title: `${license.name} (opens license)`,
        },
        license.short,
        license.url ? icon('external', 11) : null,
      ),
    );
  } else {
    right.append(el('span', { class: 'license-badge', title: license.name }, license.short));
  }

  const header = el('header', { class: 'header' }, left, right);

  const frame = createSketchFrame(current.title);
  frame.classList.add('viewer-frame');
  frame.src = previewUrl(current.previewUrl);

  let thumbnailBusy = false;
  async function captureThumb(): Promise<void> {
    if (thumbnailBusy || !onCaptureThumbnail) return;
    thumbnailBusy = true;
    if (captureBtn) captureBtn.disabled = true;
    try {
      await onCaptureThumbnail(frame);
    } finally {
      thumbnailBusy = false;
      if (captureBtn) captureBtn.disabled = false;
    }
  }

  const hud = el('div', { class: 'preview-hud' });
  hud.append(el('span', { class: 'hud-item', title: 'Created' }, current.createdAt));
  if (current.tags.length > 0) {
    hud.append(
      el('span', { class: 'hud-item', title: current.tags.join(', ') }, current.tags.map((tag) => `#${tag}`).join(' ')),
    );
  }
  hud.append(el('span', { class: 'hud-item', title: license.name }, license.name));

  const viewEl = el('section', { class: 'viewer-view' }, frame, hud);

  fullBtn.addEventListener('click', () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    if (viewEl.requestFullscreen) {
      void viewEl.requestFullscreen().catch(() => showToast('FULL_ERR'));
    } else {
      showToast('FULL_ERR');
    }
  });

  const onKeyDown = (event: KeyboardEvent): void => {
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.altKey && !event.shiftKey && event.code === 'KeyT' && onCaptureThumbnail) {
      event.preventDefault();
      void captureThumb();
      return;
    }
    if (event.key === 'Escape' && codeOpen && !drawer.current) toggleCode(false);
  };
  window.addEventListener('keydown', onKeyDown);

  const onFrameMessage = (event: MessageEvent): void => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data as { type?: unknown } | null;
    if (data && data.type === '5ketch:capture-shortcut') void captureThumb();
  };
  if (local && onCaptureThumbnail) window.addEventListener('message', onFrameMessage);

  const rootEl = el('div', {}, header, el('main', { class: 'workspace' }, viewEl), drawer.el);

  return {
    el: rootEl,
    destroy() {
      window.removeEventListener('keydown', onKeyDown);
      if (local && onCaptureThumbnail) window.removeEventListener('message', onFrameMessage);
      codeRequest += 1;
      drawer.destroy();
    },
  };
}
