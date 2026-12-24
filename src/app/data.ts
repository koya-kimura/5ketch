import type { Manifest } from './types';

export async function fetchManifest(): Promise<Manifest> {
  const res = await fetch(new URL('data/sketches.json', document.baseURI), { cache: 'no-store' });
  if (!res.ok) throw new Error(`MANIFEST_${res.status}`);
  const data: unknown = await res.json();
  if (!data || typeof data !== 'object' || !Array.isArray((data as Manifest).sketches)) {
    throw new Error('MANIFEST_INVALID');
  }
  return data as Manifest;
}

export async function fetchSketchCode(id: string, file: string): Promise<string> {
  const url = new URL(`sketches/${encodeURIComponent(id)}/${encodeURIComponent(file)}`, document.baseURI);
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`CODE_${res.status}`);
  return res.text();
}
