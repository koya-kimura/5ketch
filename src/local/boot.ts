import { fetchManifest } from '../app/data';
import { mountGallery } from '../app/gallery';
import type { Manifest, View } from '../app/types';
import { createErrorView, showToast } from '../app/util';
import { mountViewer } from '../app/viewer';
import { api, errorText } from './api';
import { createStudio } from './studio';
import { captureAndSaveThumbnail } from './thumbnail';

type Route = { name: 'gallery' } | { name: 'viewer'; id: string } | { name: 'edit'; id: string };

function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if ((parts[0] === 'sketch' || parts[0] === 'edit') && parts[1]) {
    try {
      const id = decodeURIComponent(parts[1]);
      return parts[0] === 'edit' ? { name: 'edit', id } : { name: 'viewer', id };
    } catch {
      return { name: 'gallery' };
    }
  }
  return { name: 'gallery' };
}

/** Local mode (npm run dev only): gallery + viewer + studio editor + local API. */
export async function bootLocal(root: HTMLElement): Promise<void> {
  let current: View | null = null;
  let currentHash = location.hash || '#/';
  let chain: Promise<void> = Promise.resolve();

  async function resolve(targetHash: string): Promise<{ view: View; title: string }> {
    const route = parseRoute(targetHash);
    if (route.name === 'edit') {
      const view = await createStudio(route.id);
      return { view, title: `${route.id} — 5KETCH` };
    }

    const manifest: Manifest = await fetchManifest();
    if (route.name === 'viewer') {
      const sketch = manifest.sketches.find((item) => item.id === route.id) ?? null;
      return {
        view: mountViewer({
          sketch,
          local: true,
          onCaptureThumbnail: sketch
            ? async (frame) => {
                try {
                  await captureAndSaveThumbnail(sketch.id, frame);
                  showToast('THUMB_SAVED');
                } catch (error) {
                  const code = error instanceof Error ? error.message : 'FAILED';
                  showToast(`THUMB_ERR: ${code}`);
                }
              }
            : undefined,
        }),
        title: sketch ? `${sketch.title} — 5KETCH` : 'NOT FOUND — 5KETCH',
      };
    }

    const view = mountGallery({
      manifest,
      local: true,
      onNew: async () => {
        try {
          const detail = await api.createSketch('');
          showToast(`NEW: ${detail.meta.id}`);
          location.hash = `#/edit/${encodeURIComponent(detail.meta.id)}`;
        } catch (error) {
          showToast(errorText(error, 'NEW_ERR'));
        }
      },
    });
    return { view, title: '5KETCH' };
  }

  async function render(): Promise<void> {
    const targetHash = location.hash || '#/';
    if (current && targetHash === currentHash) return;

    // Let the current view flush unsaved work (studio autosaves) before we swap it out.
    if (current?.canLeave) {
      const ok = await current.canLeave();
      if (!ok) {
        history.replaceState(null, '', currentHash);
        return;
      }
    }

    let next: { view: View; title: string };
    try {
      next = await resolve(targetHash);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      next = { view: createErrorView(message), title: 'ERR — 5KETCH' };
    }

    current?.destroy?.();
    current = next.view;
    root.replaceChildren(next.view.el);
    document.title = next.title;
    currentHash = targetHash;
  }

  function schedule(): void {
    chain = chain.then(render).catch((error: unknown) => {
      console.error('[5ketch]', error);
    });
  }

  window.addEventListener('hashchange', schedule);
  schedule();
  await chain;
}
