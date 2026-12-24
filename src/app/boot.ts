import { fetchManifest } from './data';
import { mountGallery } from './gallery';
import { createErrorView } from './util';
import { mountViewer } from './viewer';
import type { Manifest, View } from './types';

type Route = { name: 'gallery' } | { name: 'viewer'; id: string };

function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'sketch' && parts[1]) {
    try {
      return { name: 'viewer', id: decodeURIComponent(parts[1]) };
    } catch {
      return { name: 'gallery' };
    }
  }
  return { name: 'gallery' };
}

/** Public (static) mode: gallery, viewer, license, optional read-only code, theme. */
export async function bootPublic(root: HTMLElement): Promise<void> {
  let current: View | null = null;
  let manifest: Manifest | null = null;
  let chain: Promise<void> = Promise.resolve();

  async function render(): Promise<void> {
    const route = parseRoute(location.hash || '#/');
    if (!manifest) manifest = await fetchManifest();

    let next: View;
    if (route.name === 'viewer') {
      const sketch = manifest.sketches.find((item) => item.id === route.id) ?? null;
      next = mountViewer({ sketch, local: false });
      document.title = sketch ? `${sketch.title} — 5KETCH` : 'NOT FOUND — 5KETCH';
    } else {
      next = mountGallery({ manifest, local: false });
      document.title = '5KETCH';
    }
    current?.destroy?.();
    current = next;
    root.replaceChildren(next.el);
  }

  function schedule(): void {
    chain = chain.then(render).catch((error: unknown) => {
      current?.destroy?.();
      current = null;
      manifest = null;
      const message = error instanceof Error ? `ERR: ${error.message}` : 'ERR: UNKNOWN';
      root.replaceChildren(createErrorView(message).el);
    });
  }

  window.addEventListener('hashchange', schedule);
  schedule();
  await chain;
}
