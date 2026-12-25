import {
  CIRCLE_MASK_RATIO,
  DEFAULT_BOIDS_PARAMS,
  clampParamValue,
  stepBoids,
  type BoidsBody,
  type BoidsParams,
} from './gallery-boids';
import {
  GALLERY_PARAM_DEFS,
  SIZE_MAX,
  SIZE_MIN,
  formatGalleryParam,
  loadGalleryParams,
  saveGalleryParams,
} from './gallery-params';
import { icon } from './icons';
import { el, previewUrl, showToast } from './util';
import type { Manifest, SketchSummary, View } from './types';

export interface GalleryOptions {
  manifest: Manifest;
  local?: boolean;
  onNew?: () => void | Promise<void>;
}

interface BoidCard {
  card: HTMLElement;
  body: BoidsBody;
}

const NEW_BUTTON_COUNT = 5;

/**
 * Gallery home = Boids circle scene (no static grid, no falling motion).
 * Circles are masked thumbnails (80% diameter), five pow-distributed sizes,
 * and move with separation/alignment/cohesion plus a boundary inward force.
 * "5ketch" and the P parameter panel sit on the layer below the circles.
 */
export function mountGallery({ manifest, local = false, onNew }: GalleryOptions): View {
  let newBusy = false;
  const entries: HTMLElement[] = [];
  const params: BoidsParams = loadGalleryParams(DEFAULT_BOIDS_PARAMS);
  let paramsVisible = false;
  let selectedParam: keyof BoidsParams | null = null;
  const paramRows = new Map<keyof BoidsParams, { row: HTMLElement; valueEl: HTMLElement }>();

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

  function refreshParamRows(): void {
    for (const def of GALLERY_PARAM_DEFS) {
      const rowRefs = paramRows.get(def.key);
      if (!rowRefs) continue;
      rowRefs.valueEl.textContent = formatGalleryParam(def, params[def.key]);
      rowRefs.row.classList.toggle('is-selected', paramsVisible && selectedParam === def.key);
    }
  }

  function selectParam(key: keyof BoidsParams | null): void {
    selectedParam = key;
    refreshParamRows();
  }

  function setParamsVisible(visible: boolean): void {
    paramsVisible = visible;
    paramsPanel.hidden = !visible;
    paramsPanel.setAttribute('aria-hidden', String(!visible));
    selectedParam = visible ? GALLERY_PARAM_DEFS[0].key : null;
    refreshParamRows();
  }

  function toggleParams(): void {
    setParamsVisible(!paramsVisible);
  }

  function saveParams(): void {
    showToast(saveGalleryParams(params) ? 'PARAMS_SAVED' : 'SAVE_ERR');
  }

  function adjustSelected(direction: number): void {
    if (!paramsVisible || !selectedParam) return;
    const def = GALLERY_PARAM_DEFS.find((item) => item.key === selectedParam);
    if (!def) return;
    const current = params[def.key];
    const next = clampParamValue(Math.round((current + direction * def.step) / def.step) * def.step, def.min, def.max);
    params[def.key] = Number(next.toFixed(4));
    refreshParamRows();
  }

  function moveParamSelection(direction: number): void {
    if (!paramsVisible) return;
    const currentIndex = GALLERY_PARAM_DEFS.findIndex((item) => item.key === selectedParam);
    const start = currentIndex < 0 ? 0 : currentIndex;
    const nextIndex = (start + direction + GALLERY_PARAM_DEFS.length) % GALLERY_PARAM_DEFS.length;
    selectParam(GALLERY_PARAM_DEFS[nextIndex].key);
  }

  const watermark = el(
    'div',
    { class: 'gallery-watermark', 'aria-hidden': 'true' },
    ...'5ketch'.split('').map((char) => el('span', { class: 'gallery-watermark-char' }, char)),
  );
  const paramsPanel = el('aside', {
    class: 'physics-params',
    'aria-label': 'Physics parameters',
    'aria-hidden': 'true',
    hidden: true,
  });
  for (const def of GALLERY_PARAM_DEFS) {
    const valueEl = el('span', { class: 'param-value' }, formatGalleryParam(def, params[def.key]));
    const row = el(
      'div',
      {
        class: 'param-row',
        'data-param': def.key,
        role: 'button',
        title: `${def.label}: click, then ← / → to adjust`,
      },
      el('span', { class: 'param-label' }, def.label),
      valueEl,
    );
    row.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();
      selectParam(def.key);
    });
    row.addEventListener('click', (event) => {
      event.stopPropagation();
      selectParam(def.key);
    });
    paramRows.set(def.key, { row, valueEl });
    paramsPanel.append(row);
  }

  const grid = el('section', { class: 'grid-view', 'aria-label': 'Sketches' });
  const canvas = el('div', { class: 'grid-canvas' });
  grid.append(canvas);

  for (const sketch of manifest.sketches) {
    const isDraft = local && !sketch.public;
    const card = el('article', {
      class: `grid-card${isDraft ? ' is-draft' : ''}`,
      'data-sketch-id': sketch.id,
      tabindex: '0',
      role: 'link',
      'aria-label': `${sketch.title} — play`,
    });

    if (sketch.thumbUrl) {
      card.append(
        el('img', {
          class: 'grid-thumb',
          src: previewUrl(sketch.thumbUrl),
          alt: '',
          loading: 'lazy',
          decoding: 'async',
          draggable: 'false',
        }),
      );
    } else {
      // Untaken thumbnails render as a solid #0f0 circle with no text.
      card.append(el('div', { class: 'grid-fallback', 'aria-hidden': 'true' }));
    }

    if (isDraft) {
      card.append(el('span', { class: 'grid-draft-ring', 'aria-hidden': 'true' }));
    }

    const activate = (): void => openPlay(sketch);
    card.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      activate();
    });
    card.addEventListener('click', activate);
    card.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      activate();
    });

    entries.push(card);
  }

  if (local && onNew) {
    for (let index = 0; index < NEW_BUTTON_COUNT; index += 1) {
      const newCard = el('button', {
        class: 'grid-card grid-new',
        type: 'button',
        title: 'New sketch',
        'aria-label': 'New sketch',
      });
      newCard.append(
        el('span', { class: 'grid-new-ring', 'aria-hidden': 'true' }),
        icon('plus', 44),
      );
      newCard.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        event.preventDefault();
        void handleNew(newCard);
      });
      newCard.addEventListener('click', (event) => {
        // Keyboard activation (detail 0) still opens a new sketch.
        if (event.detail === 0) void handleNew(newCard);
      });
      entries.push(newCard);
    }
  }

  for (const card of entries) canvas.append(card);
  if (entries.length === 0) {
    canvas.append(el('div', { class: 'gallery-empty' }, 'NO PUBLIC SKETCHES'));
  }

  /* ------------------------------------------------------------------ *
   * Boids scene
   * ------------------------------------------------------------------ */
  let boidsRaf = 0;
  let initRaf = 0;
  let lastTime = 0;
  let viewWidth = window.innerWidth;
  let viewHeight = window.innerHeight;
  let boidCards: BoidCard[] = [];
  let boidBodies: BoidsBody[] = [];

  function measure(): void {
    viewWidth = grid.clientWidth || window.innerWidth;
    viewHeight = grid.clientHeight || window.innerHeight;
    canvas.style.height = `${viewHeight}px`;
  }

  function applyBodyTransform(card: HTMLElement, body: BoidsBody): void {
    const left = body.x - body.size / 2;
    const top = body.y - body.size / 2;
    card.style.transform = `translate3d(${left.toFixed(2)}px, ${top.toFixed(2)}px, 0)`;
  }

  function syncBodySize(item: BoidCard, size: number): void {
    if (item.body.size !== size) {
      item.body.size = size;
      item.body.radius = size * (CIRCLE_MASK_RATIO / 2);
      item.card.style.width = `${size}px`;
      item.card.style.height = `${size}px`;
    }
    applyBodyTransform(item.card, item.body);
  }

  function stepScene(now: number): void {
    boidsRaf = 0;
    if (boidBodies.length === 0) return;
    const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    stepBoids(boidBodies, dt, viewWidth, viewHeight, params);
    // SIZE also applies to the running simulation (not only on reset).
    const size = clampParamValue(params.size, SIZE_MIN, SIZE_MAX);
    for (const item of boidCards) syncBodySize(item, size);
    boidsRaf = requestAnimationFrame(stepScene);
  }

  function startBoids(): void {
    if (entries.length === 0) return;
    if (boidsRaf) cancelAnimationFrame(boidsRaf);
    boidsRaf = 0;
    measure();
    boidCards = [];
    boidBodies = [];

    const marginX = viewWidth * 0.04;
    const marginY = viewHeight * 0.04;
    const minX = -marginX;
    const maxX = viewWidth + marginX;
    const minY = -marginY;
    const maxY = viewHeight + marginY;
    const speedBase = Math.max(0, params.maxSpeed);
    const size = clampParamValue(params.size, SIZE_MIN, SIZE_MAX);

    for (const card of entries) {
      const angle = Math.random() * Math.PI * 2;
      const speed = speedBase * (0.35 + Math.random() * 0.5);
      const body: BoidsBody = {
        x: minX + Math.random() * (maxX - minX),
        y: minY + Math.random() * (maxY - minY),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size,
        radius: size * (CIRCLE_MASK_RATIO / 2),
      };
      card.classList.add('is-active');
      card.style.left = '0px';
      card.style.top = '0px';
      card.style.width = `${size}px`;
      card.style.height = `${size}px`;
      applyBodyTransform(card, body);
      boidCards.push({ card, body });
      boidBodies.push(body);
    }

    lastTime = performance.now();
    boidsRaf = requestAnimationFrame(stepScene);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;

    const key = event.key.toLowerCase();
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
    const editing =
      event.target instanceof HTMLElement &&
      event.target.closest('input, textarea, select, [contenteditable="true"]') !== null;

    if (plain && key === 'p') {
      if (editing) return;
      event.preventDefault();
      if (event.repeat) return;
      toggleParams();
      return;
    }

    if (plain && key === 's') {
      if (editing) return;
      event.preventDefault();
      if (event.repeat) return;
      saveParams();
      return;
    }

    if (paramsVisible && selectedParam) {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        adjustSelected(event.key === 'ArrowRight' ? 1 : -1);
        return;
      }
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        moveParamSelection(event.key === 'ArrowDown' ? 1 : -1);
        return;
      }
    }

    if (event.code !== 'Space' && event.key !== ' ') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest('button, a, input, textarea, select, [contenteditable="true"]')
    ) {
      return;
    }
    event.preventDefault();
    if (event.repeat) return;
    startBoids();
  }

  const rootEl = el('div', { class: 'gallery-root' }, watermark, paramsPanel, grid);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', measure);
  initRaf = requestAnimationFrame(() => {
    initRaf = 0;
    startBoids();
  });

  return {
    el: rootEl,
    destroy() {
      if (initRaf) cancelAnimationFrame(initRaf);
      if (boidsRaf) cancelAnimationFrame(boidsRaf);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', measure);
    },
  };
}
