export interface SketchMeta {
  id: string;
  title: string;
  createdAt: string;
  tags: string[];
  license: string;
  public: boolean;
  showCode: boolean;
  libraries: string[];
  files: string[];
}

export interface SketchSummary extends SketchMeta {
  previewUrl: string;
  thumbUrl: string | null;
}

export interface Manifest {
  sketches: SketchSummary[];
}

export interface AssetInfo {
  name: string;
  path: string;
  size: number;
}

export interface SketchDetail {
  meta: SketchMeta;
  files: Record<string, string>;
  assets: AssetInfo[];
}

export interface LibraryEntry {
  id: string;
  name: string;
  src?: string;
  url?: string;
  version?: string;
  builtin: boolean;
}

export interface Registry {
  libraries: LibraryEntry[];
}

export interface SketchFileGroup {
  id: string;
  title: string;
  files: string[];
}

export interface View {
  el: HTMLElement;
  destroy?: () => void;
  canLeave?: () => Promise<boolean> | boolean;
}

export type LocalPanel = 'meta' | 'lib' | 'files' | 'set';
