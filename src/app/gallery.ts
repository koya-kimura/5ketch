import { Drawer } from './drawer';
import { buildThemePanel } from './theme';
import { createSketchFrame, el, licenseInfo, pad2, previewUrl } from './util';
import type { Manifest, SketchSummary, View } from './types';

export interface GalleryOptions {
  manifest: Manifest;
  local?: boolean;
  onNew?: () => void | Promise<void>;
}

export function mountGallery({ manifest, local = false, onNew }: GalleryOptions): View {
  const drawer = new Drawer();
  let newBusy = false;

  function openEdit(sketch: SketchSummary): void {
    location.hash = `#/edit/${encodeURIComponent(sketch.id)}`;
  }

  function openPlay(sketch: SketchSummary): void {
    location.hash = `#/sketch/${encodeURIComponent(sketch.id)}`;
  }

  async function handleNew(button: HTMLButtonElement | null): Promise<void> {
    if (newBusy || !onNew) return;
    newBusy = true;
    if (button) button.disabled = true;
    try {
      await onNew();
    } finally {
      newBusy = false;
      if (button) button.disabled = false;
    }
  }

  const left = el(
    'div',
    { class: 'header-group left' },
    el('a', { class: 'brand', href: '#/', title: '5KETCH' }, '5KETCH'),
    el('span', { class: 'count', title: 'Sketches' }, pad2(manifest.sketches.length)),
  );

  if (local) {
    const newBtn = el(
      'button',
      { class: 'h-btn accent-outline', type: 'button', title: 'New sketch', onclick: () => void handleNew(newBtn) },
      '+ NEW',
    );
    left.append(newBtn);
  }

  const setBtn = el('button', { class: 'h-btn', type: 'button', title: 'Colors', 'data-drawer': 'set' }, 'SET');
  setBtn.addEventListener('click', () => drawer.toggle('set', 'SET', buildThemePanel));
  drawer.onChange = (name) => setBtn.classList.toggle('active', name === 'set');

  const header = el(
    'header',
    { class: 'header' },
    left,
    el('div', { class: 'header-group right' }, setBtn),
  );

  const grid = el('section', { class: 'grid-view', 'aria-label': 'Sketches' });

  if (manifest.sketches.length === 0) {
    const emptyButton = local
      ? el(
          'button',
          { class: 'h-btn accent-outline', type: 'button', onclick: () => void handleNew(emptyButton) },
          '+ NEW SKETCH',
        )
      : null;
    grid.append(
      el(
        'div',
        { class: 'empty-state' },
        el('div', {}, local ? 'NO SKETCHES' : 'NO PUBLIC SKETCHES'),
        emptyButton,
      ),
    );
  }

  /** @type {IntersectionObserver | null} */
  let observer: IntersectionObserver | null = null;
  const cards: Array<{ card: HTMLElement; frame: HTMLIFrameElement; sketch: SketchSummary }> = [];

  for (const sketch of manifest.sketches) {
    const frame = createSketchFrame(sketch.title);
    frame.classList.add('grid-frame');
    frame.tabIndex = -1;
    frame.setAttribute('aria-hidden', 'true');

    const license = licenseInfo(sketch.license);
    const metaText = `${local ? (sketch.public ? 'PUB' : 'DRAFT') + ' · ' : ''}${sketch.files.length} FILES`;
    const openLabel = local ? 'OPEN →' : 'PLAY →';

    const overlay = el(
      'div',
      { class: 'grid-card-overlay' },
      el(
        'div',
        { class: 'grid-card-top' },
        el('span', { class: 'grid-title' }, sketch.title),
        el('span', { class: 'grid-license', title: license.name }, license.short),
      ),
      el(
        'div',
        { class: 'grid-card-bottom' },
        el('span', { class: 'grid-meta' }, metaText),
        el(
          'span',
          { class: 'grid-actions' },
          local
            ? el(
                'button',
                {
                  class: 'grid-btn',
                  type: 'button',
                  title: `Play ${sketch.title}`,
                  'aria-label': `Play ${sketch.title}`,
                  onclick: (event: Event) => {
                    event.stopPropagation();
                    openPlay(sketch);
                  },
                },
                '▶',
              )
            : null,
          el('span', { class: 'grid-open' }, openLabel),
        ),
      ),
    );

    const card = el(
      'article',
      {
        class: 'grid-card',
        tabindex: '0',
        role: 'link',
        'aria-label': `${sketch.title} — ${local ? 'open in editor' : 'play'}`,
      },
      frame,
      overlay,
    );

    const activate = (): void => {
      if (local) openEdit(sketch);
      else openPlay(sketch);
    };
    card.addEventListener('click', activate);
    card.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if ((event.target as HTMLElement).closest('button')) return;
      event.preventDefault();
      activate();
    });

    cards.push({ card, frame, sketch });
    grid.append(card);
  }

  const mountPreview = (frame: HTMLIFrameElement, sketch: SketchSummary): void => {
    if (frame.dataset.mounted) return;
    frame.dataset.mounted = '1';
    frame.src = previewUrl(sketch.previewUrl);
  };
  const unmountPreview = (frame: HTMLIFrameElement): void => {
    if (!frame.dataset.mounted) return;
    delete frame.dataset.mounted;
    frame.src = 'about:blank';
  };

  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const item = cards.find((entryItem) => entryItem.card === entry.target);
          if (!item) continue;
          if (entry.isIntersecting) mountPreview(item.frame, item.sketch);
          else unmountPreview(item.frame);
        }
      },
      { root: grid, rootMargin: '160px 0px' },
    );
    for (const item of cards) observer.observe(item.card);
  } else {
    for (const item of cards) mountPreview(item.frame, item.sketch);
  }

  const rootEl = el('div', {}, header, el('main', { class: 'workspace' }, grid), drawer.el);

  return {
    el: rootEl,
    destroy() {
      observer?.disconnect();
      drawer.destroy();
    },
  };
}
