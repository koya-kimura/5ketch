import { buildReadOnlyCode } from './code-view';
import { fetchLibraryCode, fetchSketchCode } from './data';
import { icon } from './icons';
import { createSketchFrame, el, previewUrl } from './util';
import type { SketchSummary, View } from './types';

export interface ViewerOptions {
  sketch: SketchSummary | null;
  local?: boolean;
  onCaptureThumbnail?: (frame: HTMLIFrameElement) => Promise<void> | void;
}

export function mountViewer({ sketch, local = false, onCaptureThumbnail }: ViewerOptions): View {
  if (!sketch) {
    const back = el(
      'button',
      { class: 'h-btn icon-btn', type: 'button', 'aria-label': 'Back to gallery', onclick: () => { location.hash = '#/'; } },
      icon('back', 18),
    );
    const header = el(
      'header',
      { class: 'header' },
      el('div', { class: 'header-group left' }, back, el('span', { class: 'header-title' }, 'NOT FOUND')),
    );
    const body = el(
      'div',
      { class: 'message-view' },
      el('div', {}, 'NO SUCH SKETCH'),
      el('button', { class: 'h-btn icon-btn', type: 'button', 'aria-label': 'Back to gallery', onclick: () => { location.hash = '#/'; } }, icon('back', 18)),
    );
    return {
      el: el('div', {}, header, el('main', { class: 'workspace' }, body)),
    };
  }

  const current = sketch;

  const left = el(
    'div',
    { class: 'header-group left' },
    el(
      'button',
      { class: 'h-btn icon-btn', type: 'button', 'aria-label': 'Back to gallery', onclick: () => { location.hash = '#/'; } },
      icon('back', 18),
    ),
    el('span', { class: 'header-title' }, current.title),
  );

  const right = el('div', { class: 'header-group right' });

  let codeOpen = false;
  let codePanel: HTMLElement | null = null;
  let codeBody: HTMLElement | null = null;
  let codeTabs: HTMLElement | null = null;
  let codeRequest = 0;
  const codeCache = new Map<string, string>();

  interface CodeTab {
    key: string;
    label: string;
    load: () => Promise<string>;
  }

  const codeFiles: CodeTab[] = [
    ...current.files.map((file) => ({
      key: `sketch:${file}`,
      label: file,
      load: () => fetchSketchCode(current.id, file),
    })),
    ...(current.localLibraries ?? []).map((lib) => ({
      key: `library:${lib.src}`,
      label: lib.name,
      load: () => fetchLibraryCode(lib.src),
    })),
  ];
  let activeCodeKey = codeFiles[0]?.key ?? '';

  function renderCodeTabs(): void {
    if (!codeTabs) return;
    codeTabs.replaceChildren();
    for (const tabDef of codeFiles) {
      const tab = el(
        'button',
        {
          class: `ro-tab${tabDef.key === activeCodeKey ? ' active' : ''}`,
          type: 'button',
          role: 'tab',
          'aria-selected': String(tabDef.key === activeCodeKey),
        },
        tabDef.label,
      );
      tab.addEventListener('click', () => void selectCodeTab(tabDef.key));
      codeTabs.append(tab);
    }
  }

  async function selectCodeTab(key: string): Promise<void> {
    if (!codeBody) return;
    const tabDef = codeFiles.find((item) => item.key === key);
    if (!tabDef) return;
    activeCodeKey = key;
    renderCodeTabs();
    codeRequest += 1;
    const requestId = codeRequest;
    const body = codeBody;
    body.replaceChildren(el('div', { class: 'code-note' }, 'LOADING'));
    try {
      let code = codeCache.get(key);
      if (code === undefined) {
        code = await tabDef.load();
        codeCache.set(key, code);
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
    codePanel = el(
      'aside',
      { class: 'code-panel', 'aria-label': 'Source code (read-only)' },
      el('div', { class: 'code-panel-header' }, codeTabs),
      codeBody,
    );
    viewEl.append(codePanel);
    void selectCodeTab(activeCodeKey);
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
        'button',
        {
          class: 'h-btn icon-btn accent-outline',
          type: 'button',
          'aria-label': 'Open in editor',
          onclick: () => {
            location.hash = `#/edit/${encodeURIComponent(current.id)}`;
          },
        },
        icon('edit', 18),
      ),
    );
  }

  const header = el('header', { class: 'header' }, left, right);

  const frame = createSketchFrame(current.title);
  frame.classList.add('viewer-frame');
  frame.src = previewUrl(current.previewUrl);

  let thumbnailBusy = false;
  async function captureThumb(): Promise<void> {
    if (thumbnailBusy || !onCaptureThumbnail) return;
    thumbnailBusy = true;
    try {
      await onCaptureThumbnail(frame);
    } finally {
      thumbnailBusy = false;
    }
  }

  const viewEl = el('section', { class: 'viewer-view' }, frame);

  const onKeyDown = (event: KeyboardEvent): void => {
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.altKey && !event.shiftKey && event.code === 'KeyT' && onCaptureThumbnail) {
      event.preventDefault();
      void captureThumb();
      return;
    }
    if (event.key === 'Escape' && codeOpen) toggleCode(false);
  };
  window.addEventListener('keydown', onKeyDown);

  const onFrameMessage = (event: MessageEvent): void => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data as { type?: unknown } | null;
    if (data && data.type === '5ketch:capture-shortcut') void captureThumb();
  };
  if (local && onCaptureThumbnail) window.addEventListener('message', onFrameMessage);

  const rootEl = el('div', {}, header, el('main', { class: 'workspace' }, viewEl));

  return {
    el: rootEl,
    destroy() {
      window.removeEventListener('keydown', onKeyDown);
      if (local && onCaptureThumbnail) window.removeEventListener('message', onFrameMessage);
      codeRequest += 1;
    },
  };
}
