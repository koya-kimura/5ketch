import { api } from './api';

interface ThumbnailReply {
  type?: unknown;
  id?: unknown;
  ok?: unknown;
  dataUrl?: unknown;
}

/** Ask the sandboxed preview frame for its current rendered canvas as a 600x600 WebP. */
export function captureThumbnailFromFrame(frame: HTMLIFrameElement, timeoutMs = 6000): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const target = frame.contentWindow;
    if (!target) {
      reject(new Error('NO_FRAME'));
      return;
    }
    const requestId = Date.now() + Math.random();
    let settled = false;
    const cleanup = (): void => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
    };
    const fail = (code: string): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(code));
    };
    const succeed = (blob: Blob): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(blob);
    };
    const onMessage = (event: MessageEvent): void => {
      if (event.source !== target) return;
      const data = event.data as ThumbnailReply | null;
      if (!data || data.type !== '5ketch:thumbnail' || data.id !== requestId) return;
      if (data.ok !== true || typeof data.dataUrl !== 'string' || !data.dataUrl.startsWith('data:image/webp')) {
        fail('CAPTURE_FAILED');
        return;
      }
      fetch(data.dataUrl)
        .then((res) => res.blob())
        .then((blob) => {
          if (blob.type !== 'image/webp') {
            fail('CAPTURE_FAILED');
            return;
          }
          succeed(blob);
        })
        .catch(() => fail('CAPTURE_FAILED'));
    };
    const timer = window.setTimeout(() => fail('CAPTURE_TIMEOUT'), timeoutMs);
    window.addEventListener('message', onMessage);
    target.postMessage({ type: '5ketch:capture-thumbnail', id: requestId }, '*');
  });
}

export async function captureAndSaveThumbnail(id: string, frame: HTMLIFrameElement): Promise<{ size: number }> {
  const blob = await captureThumbnailFromFrame(frame);
  return api.saveThumbnail(id, blob);
}

/** Bridge the shortcut pressed inside the preview iframe (where parent keydown never fires). */
export function bindIframeThumbnailShortcut(frame: HTMLIFrameElement, capture: () => void): () => void {
  const onMessage = (event: MessageEvent): void => {
    if (event.source !== frame.contentWindow) return;
    const data = event.data as { type?: unknown } | null;
    if (data && data.type === '5ketch:capture-shortcut') capture();
  };
  window.addEventListener('message', onMessage);
  return () => window.removeEventListener('message', onMessage);
}
