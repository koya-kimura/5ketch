import {
  CIRCLE_RADIUS_RATIO,
  DEFAULT_PHYSICS_PARAMS,
  createBody,
  maxBodyMotion,
  randomFallSize,
  stepPhysics,
  type PhysicsBody,
  type PhysicsLine,
  type PhysicsParams,
} from './gallery-physics';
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

interface FallingCard {
  card: HTMLElement;
  body: PhysicsBody;
}

interface ParamDef {
  key: keyof PhysicsParams;
  label: string;
  min: number;
  max: number;
  step: number;
  digits: number;
}

const NEW_BUTTON_COUNT = 5;
const LINE_NS = 'http://www.w3.org/2000/svg';

const PARAM_DEFS: ParamDef[] = [
  { key: 'gravity', label: 'GRAVITY', min: 0, max: 5000, step: 100, digits: 0 },
  { key: 'bounce', label: 'BOUNCE', min: 0, max: 0.95, step: 0.02, digits: 2 },
  { key: 'friction', label: 'FRICTION', min: 0, max: 1, step: 0.05, digits: 2 },
  { key: 'spin', label: 'SPIN', min: 0, max: 8, step: 0.2, digits: 1 },
  { key: 'lines', label: 'LINES', min: 0, max: 16, step: 1, digits: 0 },
  { key: 'spread', label: 'SPREAD', min: 0.2, max: 1, step: 0.05, digits: 2 },
  { key: 'kick', label: 'KICK', min: 0, max: 300, step: 10, digits: 0 },
  { key: 'sizePow', label: 'SIZE_POW', min: 0.25, max: 5, step: 0.25, digits: 2 },
  { key: 'walls', label: 'WALLS', min: 0, max: 1, step: 1, digits: 0 },
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function formatParam(def: ParamDef, value: number): string {
  return value.toFixed(def.digits);
}

/**
 * Gallery home = falling circle scene (no static grid).
 * Circles are masked thumbnails (80% diameter), five pow-distributed sizes,
 * full circle collision + rotational impulses. "5ketch" and the Shift
 * parameter panel sit on the layer below the circles.
 */
export function mountGallery({ manifest, local = false, onNew }: GalleryOptions): View {
  let newBusy = false;
  const entries: GalleryEntry[] = [];
  const params: PhysicsParams = { ...DEFAULT_PHYSICS_PARAMS };
  let paramsVisible = false;
  let selectedParam: keyof PhysicsParams | null = null;
  const paramRows = new Map<keyof PhysicsParams, { row: HTMLElement; valueEl: HTMLElement }>();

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

  function selectParam(key: keyof PhysicsParams | null): void {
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
  const lineSvg = document.createElementNS(LINE_NS, 'svg');
  lineSvg.setAttribute('class', 'physics-lines');
  lineSvg.setAttribute('aria-hidden', 'true');
  lineSvg.setAttribute('preserveAspectRatio', 'none');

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
   * Physics scene
   * ------------------------------------------------------------------ */
  let physicsRaf = 0;
  let initRaf = 0;
  let lastTime = 0;
  let slowFrames = 0;
  let fallingCards: FallingCard[] = [];
  let activeLines: PhysicsLine[] = [];

  function generateLines(count: number, width: number, height: number): PhysicsLine[] {
    const total = Math.max(0, Math.round(Number.isFinite(count) ? count : 0));
    if (total === 0) return [];
    const lines: PhysicsLine[] = [];
    const bandTop = height * 0.14;
    const bandBottom = height * 0.88;
    const band = (bandBottom - bandTop) / total;
    for (let index = 0; index < total; index += 1) {
      const cy = bandTop + band * (index + 0.5) + (Math.random() - 0.5) * band * 0.45;
      const length = width * (0.22 + Math.random() * 0.28);
      const angle = (index % 2 === 0 ? 1 : -1) * (0.08 + Math.random() * 0.26);
      const cx = width * 0.5 + (Math.random() - 0.5) * width * 0.34;
      const dx = Math.cos(angle) * length * 0.5;
      const dy = Math.sin(angle) * length * 0.5;
      lines.push({ x1: cx - dx, y1: cy - dy, x2: cx + dx, y2: cy + dy });
    }
    return lines;
  }

  function renderLines(lines: PhysicsLine[], width: number, height: number): void {
    lineSvg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    lineSvg.replaceChildren();
    for (const line of lines) {
      const node = document.createElementNS(LINE_NS, 'line');
      node.setAttribute('class', 'physics-line');
      node.setAttribute('x1', line.x1.toFixed(2));
      node.setAttribute('y1', line.y1.toFixed(2));
      node.setAttribute('x2', line.x2.toFixed(2));
      node.setAttribute('y2', line.y2.toFixed(2));
      lineSvg.append(node);
    }
  }

  function applyBodyTransform(card: HTMLElement, body: PhysicsBody): void {
    const left = body.x - body.size / 2;
    const top = body.y - body.size / 2;
    card.style.transform = `translate3d(${left.toFixed(2)}px, ${top.toFixed(2)}px, 0) rotate(${body.angle.toFixed(3)}rad)`;
  }

  function stepFalling(now: number): void {
    physicsRaf = 0;
    if (fallingCards.length === 0) return;
    const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    const width = grid.clientWidth || window.innerWidth;
    const height = grid.clientHeight || window.innerHeight;
    canvas.style.height = `${height}px`;
    const bodies = fallingCards.map((item) => item.body);
    stepPhysics(bodies, dt, width, height, params, activeLines);
    for (const item of fallingCards) {
      if (!item.body.active) continue;
      applyBodyTransform(item.card, item.body);
    }
    const motion = maxBodyMotion(bodies);
    if (motion < 12) slowFrames += 1;
    else slowFrames = 0;
    if (bodies.some((body) => body.active) && slowFrames < 24) {
      physicsRaf = requestAnimationFrame(stepFalling);
    }
  }

  function startDrop(): void {
    if (entries.length === 0) return;
    if (physicsRaf) cancelAnimationFrame(physicsRaf);
    physicsRaf = 0;
    slowFrames = 0;
    grid.classList.add('is-falling');
    canvas.classList.add('is-falling');
    const width = grid.clientWidth || window.innerWidth;
    const height = grid.clientHeight || window.innerHeight;
    canvas.style.height = `${height}px`;
    activeLines = generateLines(params.lines, width, height);
    renderLines(activeLines, width, height);
    const spread = clamp(params.spread, 0.15, 1);
    const fieldWidth = width * spread;
    const fieldLeft = (width - fieldWidth) / 2;
    const kick = Math.max(0, params.kick);
    const spinScale = Math.max(0, params.spin);
    fallingCards = [];

    // Pick the five-tier sizes first, then pack the circles loosely in a tall
    // chute above the viewport inside the SPREAD field. This avoids an initial
    // overlap explosion pushing circles straight to the screen edges.
    const sizes = entries.map(() => randomFallSize(Math.random, params.sizePow));
    const totalArea = sizes.reduce((sum, size) => {
      const radius = size * CIRCLE_RADIUS_RATIO;
      return sum + Math.PI * radius * radius;
    }, 0);
    const packHeight = Math.max(300, totalArea / Math.max(1, fieldWidth * 0.55) + 180);
    const placed: Array<{ x: number; y: number; radius: number }> = [];
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const size = sizes[index];
      const radius = size * CIRCLE_RADIUS_RATIO;
      const minX = fieldLeft + radius;
      const maxX = fieldLeft + fieldWidth - radius;
      let x = maxX > minX ? minX + Math.random() * (maxX - minX) : width / 2;
      let y = -radius - Math.random() * packHeight;
      let placedOk = false;
      for (let attempt = 0; attempt < 160; attempt += 1) {
        const candidateX = maxX > minX ? minX + Math.random() * (maxX - minX) : width / 2;
        const candidateY = -radius - Math.random() * packHeight;
        const clear = placed.every((other) => {
          const dx = other.x - candidateX;
          const dy = other.y - candidateY;
          const minDist = other.radius + radius + 10;
          return dx * dx + dy * dy >= minDist * minDist;
        });
        if (clear) {
          x = candidateX;
          y = candidateY;
          placedOk = true;
          break;
        }
      }
      if (!placedOk) {
        // Extremely tight fields: stack the remaining circles upward without overlap.
        const top = placed.reduce((min, other) => Math.min(min, other.y - other.radius), 0);
        y = top - radius - 12;
      }
      placed.push({ x, y, radius });
      const body = createBody(
        size,
        x,
        y,
        (Math.random() - 0.5) * 2 * kick,
        20 + Math.random() * 80,
        (Math.random() - 0.5) * Math.PI,
        (Math.random() - 0.5) * 2 * spinScale,
      );
      entry.card.classList.add('is-falling');
      entry.card.style.left = '0px';
      entry.card.style.top = '0px';
      entry.card.style.width = `${size}px`;
      entry.card.style.height = `${size}px`;
      applyBodyTransform(entry.card, body);
      fallingCards.push({ card: entry.card, body });
    }

    lastTime = performance.now();
    physicsRaf = requestAnimationFrame(stepFalling);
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
    startDrop();
  }

  const rootEl = el('div', { class: 'gallery-root' }, watermark, lineSvg, paramsPanel, grid);
  window.addEventListener('keydown', onKeyDown);
  initRaf = requestAnimationFrame(() => {
    initRaf = 0;
    startDrop();
  });

  return {
    el: rootEl,
    destroy() {
      if (initRaf) cancelAnimationFrame(initRaf);
      if (physicsRaf) cancelAnimationFrame(physicsRaf);
      window.removeEventListener('keydown', onKeyDown);
    },
  };
}
