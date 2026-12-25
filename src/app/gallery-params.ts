import type { BoidsParams } from './gallery-boids';

export interface GalleryParamDef {
  key: keyof BoidsParams;
  label: string;
  min: number;
  max: number;
  step: number;
  digits: number;
}

export interface ParamStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const SIZE_MIN = 20;
export const SIZE_MAX = 400;
export const GALLERY_PARAMS_STORAGE_KEY = '5ketch.galleryParams';

export const GALLERY_PARAM_DEFS: GalleryParamDef[] = [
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

function defaultStorage(): ParamStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function formatGalleryParam(def: GalleryParamDef, value: number): string {
  return value.toFixed(def.digits);
}

/** Merge stored values into defaults; out-of-range numbers are clamped and invalid entries ignored. */
export function normalizeGalleryParams(raw: unknown, defaults: BoidsParams): BoidsParams {
  const next: BoidsParams = { ...defaults };
  if (!raw || typeof raw !== 'object') return next;
  const record = raw as Record<string, unknown>;
  for (const def of GALLERY_PARAM_DEFS) {
    const value = record[def.key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      const clamped = Math.min(def.max, Math.max(def.min, value));
      next[def.key] = Number(clamped.toFixed(4));
    }
  }
  return next;
}

export function loadGalleryParams(
  defaults: BoidsParams,
  storage: ParamStorage | null = defaultStorage(),
): BoidsParams {
  try {
    const raw = storage?.getItem(GALLERY_PARAMS_STORAGE_KEY);
    if (!raw) return { ...defaults };
    return normalizeGalleryParams(JSON.parse(raw), defaults);
  } catch {
    return { ...defaults };
  }
}

export function saveGalleryParams(
  params: BoidsParams,
  storage: ParamStorage | null = defaultStorage(),
): boolean {
  try {
    if (!storage) return false;
    storage.setItem(GALLERY_PARAMS_STORAGE_KEY, JSON.stringify(params));
    return true;
  } catch {
    return false;
  }
}
