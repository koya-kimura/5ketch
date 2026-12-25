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

async function fetchCodeUrl(url: URL): Promise<string> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`CODE_${res.status}`);
  return res.text();
}

export async function fetchSketchCode(id: string, file: string): Promise<string> {
  const url = new URL(`sketches/${encodeURIComponent(id)}/${encodeURIComponent(file)}`, document.baseURI);
  return fetchCodeUrl(url);
}

export async function fetchLibraryCode(src: string): Promise<string> {
  return fetchCodeUrl(new URL(src, document.baseURI));
}
