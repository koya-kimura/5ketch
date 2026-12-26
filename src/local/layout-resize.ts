import { UI_ZOOM } from '../../shared/ui.mjs';

export interface RatioStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const EDITOR_RATIO_KEY = '5ketch.editorRatio';
const CONSOLE_RATIO_KEY = '5ketch.consoleRatio';
const DEFAULT_EDITOR_RATIO = 0.5;
const MIN_EDITOR_RATIO = 0.2;
const MAX_EDITOR_RATIO = 0.8;
const DEFAULT_CONSOLE_RATIO = 0.2;
const MIN_CONSOLE_RATIO = 0.08;
const MAX_CONSOLE_RATIO = 0.6;
const MIN_CONSOLE_HEIGHT = 88 * UI_ZOOM;
const MIN_CODE_HEIGHT = 120 * UI_ZOOM;
const KEYBOARD_STEP = 0.02;

function defaultStorage(): RatioStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function clampRatio(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function loadStoredRatio(
  key: string,
  fallback: number,
  min: number,
  max: number,
  storage?: RatioStorage | null,
): number {
  try {
    const store = storage === undefined ? defaultStorage() : storage;
    if (!store) return fallback;
    const raw = store.getItem(key);
    if (raw === null) return fallback;
    const value = Number(raw);
    if (Number.isFinite(value)) return clampRatio(value, min, max);
  } catch {
    // ignore storage failures
  }
  return fallback;
}

export function storeRatio(key: string, value: number, storage?: RatioStorage | null): void {
  try {
    const store = storage === undefined ? defaultStorage() : storage;
    store?.setItem(key, value.toFixed(4));
  } catch {
    // ignore storage failures
  }
}

export interface LayoutResizerOptions {
  studioEl: HTMLElement;
  editorPane: HTMLElement;
  paneResizer: HTMLElement;
  consoleResizer: HTMLElement;
}

export interface LayoutResizerController {
  destroy(): void;
}

/** Wires the editor/preview and code/console boundary resizers and restores stored ratios. */
export function mountLayoutResizers({
  studioEl,
  editorPane,
  paneResizer,
  consoleResizer,
}: LayoutResizerOptions): LayoutResizerController {
  let editorRatio = loadStoredRatio(EDITOR_RATIO_KEY, DEFAULT_EDITOR_RATIO, MIN_EDITOR_RATIO, MAX_EDITOR_RATIO);
  let consoleRatio = loadStoredRatio(CONSOLE_RATIO_KEY, DEFAULT_CONSOLE_RATIO, MIN_CONSOLE_RATIO, MAX_CONSOLE_RATIO);
  let activeResizeCleanup: (() => void) | null = null;

  function applyLayoutRatios(): void {
    studioEl.style.setProperty('--editor-ratio', String(editorRatio));
    editorPane.style.setProperty('--console-ratio', String(consoleRatio));
    paneResizer.setAttribute('aria-valuenow', String(Math.round(editorRatio * 100)));
    consoleResizer.setAttribute('aria-valuenow', String(Math.round(consoleRatio * 100)));
    const column = getComputedStyle(studioEl).flexDirection === 'column';
    paneResizer.setAttribute('aria-orientation', column ? 'horizontal' : 'vertical');
  }

  function beginResizeDrag(
    event: PointerEvent,
    target: HTMLElement,
    bodyClass: string,
    onMove: (moveEvent: PointerEvent) => void,
    onEnd?: () => void,
  ): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    activeResizeCleanup?.();
    target.classList.add('is-dragging');
    document.body.classList.add(bodyClass);
    const cleanup = (): void => {
      target.classList.remove('is-dragging');
      document.body.classList.remove(bodyClass);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      activeResizeCleanup = null;
    };
    const move = (moveEvent: PointerEvent): void => {
      onMove(moveEvent);
    };
    const end = (): void => {
      cleanup();
      onEnd?.();
    };
    activeResizeCleanup = cleanup;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  // Code <-> console boundary (drag vertically).
  consoleResizer.addEventListener('pointerdown', (event) => {
    const paneRect = editorPane.getBoundingClientRect();
    const maxHeight = Math.max(MIN_CONSOLE_HEIGHT, paneRect.height - MIN_CODE_HEIGHT);
    beginResizeDrag(
      event,
      consoleResizer,
      'is-resizing-console',
      (moveEvent) => {
        const height = Math.min(maxHeight, Math.max(MIN_CONSOLE_HEIGHT, paneRect.bottom - moveEvent.clientY));
        consoleRatio = clampRatio(
          height / Math.max(1, window.innerHeight),
          MIN_CONSOLE_RATIO,
          MAX_CONSOLE_RATIO,
        );
        applyLayoutRatios();
      },
      () => storeRatio(CONSOLE_RATIO_KEY, consoleRatio),
    );
  });
  consoleResizer.addEventListener('dblclick', () => {
    consoleRatio = DEFAULT_CONSOLE_RATIO;
    applyLayoutRatios();
    storeRatio(CONSOLE_RATIO_KEY, consoleRatio);
  });
  consoleResizer.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    event.stopPropagation();
    const delta = event.key === 'ArrowUp' ? KEYBOARD_STEP : -KEYBOARD_STEP;
    consoleRatio = clampRatio(consoleRatio + delta, MIN_CONSOLE_RATIO, MAX_CONSOLE_RATIO);
    applyLayoutRatios();
    storeRatio(CONSOLE_RATIO_KEY, consoleRatio);
  });

  // Editor <-> preview boundary (drag horizontally, or vertically in narrow stacked layout).
  paneResizer.addEventListener('pointerdown', (event) => {
    const studioRect = studioEl.getBoundingClientRect();
    const column = getComputedStyle(studioEl).flexDirection === 'column';
    beginResizeDrag(
      event,
      paneResizer,
      column ? 'is-resizing-column' : 'is-resizing-pane',
      (moveEvent) => {
        const raw = column
          ? (moveEvent.clientY - studioRect.top) / Math.max(1, studioRect.height)
          : (moveEvent.clientX - studioRect.left) / Math.max(1, studioRect.width);
        editorRatio = clampRatio(raw, MIN_EDITOR_RATIO, MAX_EDITOR_RATIO);
        applyLayoutRatios();
      },
      () => storeRatio(EDITOR_RATIO_KEY, editorRatio),
    );
  });
  paneResizer.addEventListener('dblclick', () => {
    editorRatio = DEFAULT_EDITOR_RATIO;
    applyLayoutRatios();
    storeRatio(EDITOR_RATIO_KEY, editorRatio);
  });
  paneResizer.addEventListener('keydown', (event) => {
    const column = getComputedStyle(studioEl).flexDirection === 'column';
    const dec = column ? 'ArrowUp' : 'ArrowLeft';
    const inc = column ? 'ArrowDown' : 'ArrowRight';
    if (event.key !== dec && event.key !== inc) return;
    event.preventDefault();
    event.stopPropagation();
    editorRatio = clampRatio(
      editorRatio + (event.key === inc ? KEYBOARD_STEP : -KEYBOARD_STEP),
      MIN_EDITOR_RATIO,
      MAX_EDITOR_RATIO,
    );
    applyLayoutRatios();
    storeRatio(EDITOR_RATIO_KEY, editorRatio);
  });

  function onStudioResize(): void {
    applyLayoutRatios();
  }
  window.addEventListener('resize', onStudioResize);
  applyLayoutRatios();

  return {
    destroy(): void {
      activeResizeCleanup?.();
      window.removeEventListener('resize', onStudioResize);
    },
  };
}
