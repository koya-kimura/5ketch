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

export interface ManifestLibrary {
  name: string;
  src: string;
  version: string;
}

export interface SketchSummary extends SketchMeta {
  localLibraries: ManifestLibrary[];
  previewUrl: string;
  thumbUrl: string | null;
}

export interface Manifest {
  sketches: SketchSummary[];
}

export interface AssetInfo {
  name: string;
  /** Path relative to the shared assets/ root, e.g. "images/foo.png". */
  path: string;
  size: number;
}

export interface AssetLibrary {
  folders: string[];
  assets: AssetInfo[];
}

export interface AssetUsageSketch {
  id: string;
  title: string;
  files: string[];
  count: number;
}

export interface AssetUsage {
  path: string;
  kind: 'file' | 'folder';
  usedBy: AssetUsageSketch[];
  total: number;
  references: number;
}

export interface AssetReferenceUpdate {
  sketchId: string;
  file: string;
  content: string;
}

export interface AssetRenameResult {
  from: string;
  to: string;
  kind: 'file' | 'folder';
  referencesUpdated: AssetReferenceUpdate[];
  referenceCount: number;
}

export interface SketchDetail {
  meta: SketchMeta;
  files: Record<string, string>;
}

export interface LibraryEntry {
  id: string;
  name: string;
  src?: string;
  url?: string;
  version?: string;
  retired?: boolean;
  builtin: boolean;
}

export interface Registry {
  libraries: LibraryEntry[];
}

export interface View {
  el: HTMLElement;
  destroy?: () => void;
  canLeave?: () => Promise<boolean> | boolean;
}

export type LocalPanel = 'meta' | 'lib' | 'files' | 'set';
