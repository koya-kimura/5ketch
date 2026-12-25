import {
  CIRCLE_MASK_RATIO,
  DEFAULT_BOIDS_PARAMS,
  stepBoids,
  type BoidsBody,
  type BoidsParams,
} from './gallery-boids';
import { icon } from './icons';
import { el, previewUrl } from './util';
import type { Manifest, SketchSummary, View } from './types';

export interface GalleryOptions {
  manifest: Manifest;
  local?: boolean;
  onNew?: () => void | Promise<void>;
}

interface GalleryEntry {
  id: string;
  card: HTMLElement;
  sketch?: SketchSummary;
}

interface BoidCard {
  card: HTMLElement;
  body: BoidsBody;
}

interface ParamDef {
  key: keyof BoidsParams;
  label: string;
  min: number;
  max: number;
  step: number;
  digits: number;
}

const NEW_BUTTON_COUNT = 5;
const SIZE_MIN = 20;
const SIZE_MAX = 400;

const PARAM_DEFS: ParamDef[] = [
  { key: 'maxSpeed', label: 'MAX_SPEED', min: 0, max: 600, step: 10, digits: 0 },
  { key: 'maxForce', label: 'MAX_FORCE', min: 0, max: 3000, step: 20, digits: 0 },
  { key: 'separationWeight', label: 'SEP_WEIGHT', min: 0, max: 10, step: 0.1, digits: 1 },
  { key: 'alignmentWeight', label: 'ALIGN_WEIGHT', min: 0, max: 10, step: 0.1, digits: 1 },
  { key: 'cohesionWeight', label: 'COHESION_WEIGHT', min: 0, max: 10, step: 0.1, digits: 1 },
  { key: 'separationRadius', label: 'SEP_RADIUS', min: 0, max: 400, step: 10, digits: 0 },
  { key: 'alignmentRadius', label: 'ALIGN_RADIUS', min: 0, max: 600, step: 10, digits: 0 },
  { key: 'cohesionRadius', label: 'COHESION_RADIUS', min: 0, max: 800, step: 10, digits: 0 },
  { key: 'boundaryRadius', label: 'BOUNDARY_RADIUS', min: 0.8, max: 2, step: 0.02, digits: 2 },
  { key: 'boundaryWeight', label: 'BOUNDARY_WEIGHT', min: 0, max: 10, step: 0.1, digits: 1 },
  { key: 'size', label: 'SIZE', min: SIZE_MIN, max: SIZE_MAX, step: 5, digits: 0 },
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function formatParam(def: ParamDef, value: number): string {
  return value.toFixed(def.digits);
}

/**
 * Gallery home = Boids circle scene (no static grid, no falling motion).
 * Circles are masked thumbnails (80% diameter), five pow-distributed sizes,
 * and move with separation/alignment/cohesion plus a boundary inward force.
 * "5ketch" and the Shift parameter panel sit on the layer below the circles.
 */
export function mountGallery({ manifest, local = false, onNew }: GalleryOptions): View {
  let newBusy = false;
  const entries: GalleryEntry[] = [];
  const params: BoidsParams = { ...DEFAULT_BOIDS_PARAMS };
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
    for (const def of PARAM_DEFS) {
      const rowRefs = paramRows.get(def.key);
      if (!rowRefs) continue;
      rowRefs.valueEl.textContent = formatParam(def, params[def.key]);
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
    selectedParam = visible ? PARAM_DEFS[0].key : null;
    refreshParamRows();
  }

  function toggleParams(): void {
    setParamsVisible(!paramsVisible);
  }

  function adjustSelected(direction: number): void {
    if (!paramsVisible || !selectedParam) return;
    const def = PARAM_DEFS.find((item) => item.key === selectedParam);
    if (!def) return;
    const current = params[def.key];
    const next = clamp(Math.round((current + direction * def.step) / def.step) * def.step, def.min, def.max);
    params[def.key] = Number(next.toFixed(4));
    refreshParamRows();
  }

  function moveParamSelection(direction: number): void {
    if (!paramsVisible) return;
    const currentIndex = PARAM_DEFS.findIndex((item) => item.key === selectedParam);
    const start = currentIndex < 0 ? 0 : currentIndex;
    const nextIndex = (start + direction + PARAM_DEFS.length) % PARAM_DEFS.length;
    selectParam(PARAM_DEFS[nextIndex].key);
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
  for (const def of PARAM_DEFS) {
    const valueEl = el('span', { class: 'param-value' }, formatParam(def, params[def.key]));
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
      card.append(
        el(
          'div',
          { class: 'grid-fallback' },
          el('span', { class: 'grid-fallback-kicker' }, '5KETCH'),
          el('span', { class: 'grid-fallback-title' }, sketch.title),
        ),
      );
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

    entries.push({ id: sketch.id, card, sketch });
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
      entries.push({ id: `__new_${index}__`, card: newCard });
    }
  }

  for (const entry of entries) canvas.append(entry.card);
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
    const size = clamp(params.size, SIZE_MIN, SIZE_MAX);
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
    const size = clamp(params.size, SIZE_MIN, SIZE_MAX);

    for (const entry of entries) {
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
      entry.card.classList.add('is-active');
      entry.card.style.left = '0px';
      entry.card.style.top = '0px';
      entry.card.style.width = `${size}px`;
      entry.card.style.height = `${size}px`;
      applyBodyTransform(entry.card, body);
      boidCards.push({ card: entry.card, body });
      boidBodies.push(body);
    }

    lastTime = performance.now();
    boidsRaf = requestAnimationFrame(stepScene);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;

    if (event.key === 'Shift' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (event.repeat) return;
      toggleParams();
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
