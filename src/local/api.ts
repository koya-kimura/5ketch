import type {
  AssetInfo,
  AssetLibrary,
  AssetRenameResult,
  AssetUsage,
  LibraryEntry,
  Registry,
  SketchDetail,
  SketchMeta,
} from '../app/types';

const BASE_HEADERS: Record<string, string> = { 'x-5ketch-local': '1' };

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message?: string) {
    super(message || code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return `${fallback}: ${error.code}`;
  return fallback;
}

interface RequestOptions {
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
}

async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { ...BASE_HEADERS, ...(options.headers || {}) };
  let body = options.body;
  if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.json);
  }
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body, cache: 'no-store' });
  } catch {
    throw new ApiError('NETWORK', 0, 'Network error');
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const payload = (data && typeof data === 'object' ? data : {}) as { error?: unknown; message?: unknown };
    const code = typeof payload.error === 'string' ? payload.error : `HTTP_${res.status}`;
    const message = typeof payload.message === 'string' ? payload.message : code;
    throw new ApiError(code, res.status, message);
  }
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  getSketch(id: string): Promise<SketchDetail> {
    return request<SketchDetail>('GET', `/api/sketches/${enc(id)}`);
  },

  listLibs(): Promise<Registry> {
    return request<Registry>('GET', '/api/libs');
  },

  createSketch(title = ''): Promise<SketchDetail> {
    return request<SketchDetail>('POST', '/api/sketches', { json: { title } });
  },

  saveMeta(id: string, meta: SketchMeta): Promise<{ meta: SketchMeta }> {
    return request<{ meta: SketchMeta }>('PUT', `/api/sketches/${enc(id)}/meta`, { json: meta });
  },

  async saveFile(id: string, name: string, content: string): Promise<void> {
    await request<{ ok: boolean }>('PUT', `/api/sketches/${enc(id)}/files/${enc(name)}`, {
      body: content,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  },

  createFile(
    id: string,
    options: { name?: string; content?: string } = {},
  ): Promise<{ meta: SketchMeta; name: string; content: string }> {
    return request<{ meta: SketchMeta; name: string; content: string }>(
      'POST',
      `/api/sketches/${enc(id)}/files`,
      { json: options },
    );
  },

  renameFile(id: string, name: string, to: string): Promise<{ meta: SketchMeta }> {
    return request<{ meta: SketchMeta }>(
      'POST',
      `/api/sketches/${enc(id)}/files/${enc(name)}/rename`,
      { json: { to } },
    );
  },

  deleteFile(id: string, name: string): Promise<{ meta: SketchMeta }> {
    return request<{ meta: SketchMeta }>('DELETE', `/api/sketches/${enc(id)}/files/${enc(name)}`);
  },

  listAssets(): Promise<AssetLibrary> {
    return request<AssetLibrary>('GET', '/api/assets');
  },

  uploadAsset(folder: string, file: File): Promise<AssetInfo> {
    return request<AssetInfo>('POST', '/api/assets', {
      body: file,
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-filename': enc(file.name),
        'x-folder': enc(folder),
      },
    });
  },

  createAssetFolder(path: string): Promise<{ path: string }> {
    return request<{ path: string }>('POST', '/api/assets/folders', { json: { path } });
  },

  renameAsset(from: string, to: string): Promise<AssetRenameResult> {
    return request<AssetRenameResult>('POST', '/api/assets/rename', { json: { from, to } });
  },

  getAssetUsage(path: string): Promise<AssetUsage> {
    return request<AssetUsage>('GET', `/api/assets/usage?path=${enc(path)}`);
  },

  deleteAsset(path: string): Promise<{ ok: boolean; path: string; kind: 'file' | 'folder' }> {
    return request<{ ok: boolean; path: string; kind: 'file' | 'folder' }>(
      'DELETE',
      `/api/assets?path=${enc(path)}`,
    );
  },

  saveThumbnail(id: string, blob: Blob): Promise<{ ok: boolean; path: string; size: number }> {
    return request<{ ok: boolean; path: string; size: number }>('POST', `/api/sketches/${enc(id)}/thumbnail`, {
      body: blob,
      headers: { 'Content-Type': 'image/webp' },
    });
  },

  async deleteSketch(id: string): Promise<void> {
    await request<{ ok: boolean }>('DELETE', `/api/sketches/${enc(id)}`);
  },

  uploadLibrary(
    file: File,
    bump: 'patch' | 'minor' | 'major' = 'patch',
  ): Promise<{ registry: Registry; entry: LibraryEntry; updated: boolean; changed: boolean }> {
    return request<{ registry: Registry; entry: LibraryEntry; updated: boolean; changed: boolean }>('POST', '/api/libs', {
      body: file,
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-filename': enc(file.name),
        'x-bump': bump,
      },
    });
  },

  setLibraryVersion(id: string, version: string): Promise<{ registry: Registry; entry: LibraryEntry }> {
    return request<{ registry: Registry; entry: LibraryEntry }>('PUT', `/api/libs/${enc(id)}/version`, {
      json: { version },
    });
  },

  addLibraryFromSketch(
    sketchId: string,
    file: string,
    bump: 'patch' | 'minor' | 'major' = 'patch',
  ): Promise<{ registry: Registry; entry: LibraryEntry; updated: boolean; changed: boolean; source: { sketchId: string; file: string } }> {
    return request<{ registry: Registry; entry: LibraryEntry; updated: boolean; changed: boolean; source: { sketchId: string; file: string } }>(
      'POST',
      '/api/libs/from-sketch',
      { json: { sketchId, file, bump } },
    );
  },

  deleteLibrary(id: string): Promise<{ registry: Registry; retired: boolean; usedBy: number }> {
    return request<{ registry: Registry; retired: boolean; usedBy: number }>('DELETE', `/api/libs/${enc(id)}`);
  },
};
