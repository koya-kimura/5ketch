import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import {
  copyLineDown,
  copyLineUp,
  defaultKeymap,
  deleteLine,
  history,
  historyKeymap,
  indentWithTab,
  moveLineDown,
  moveLineUp,
  toggleComment,
} from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import {
  findNext,
  findPrevious,
  gotoLine,
  highlightSelectionMatches,
  search,
  searchKeymap,
  searchPanelOpen,
  selectNextOccurrence,
  selectSelectionMatches,
} from '@codemirror/search';
import {
  bracketMatching,
  codeFolding,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { LICENSES } from '../../shared/licenses.mjs';
import {
  assetBaseName,
  assetParent,
  bumpLibVersion,
  findLibraryByFileName,
  isCodeFileName,
  isLibVersion,
  localLibraryFileName,
  localLibraryMatchesFile,
  normalizeLibVersion,
  sanitizeCodeFileName,
  sanitizeLibFileName,
} from '../../shared/validate.mjs';
import { Drawer } from '../app/drawer';
import { icon, type IconName } from '../app/icons';
import type { AssetInfo, AssetUsage, LibraryEntry, LocalPanel, SketchMeta, View } from '../app/types';
import { copyToClipboard, createSketchFrame, el, previewUrl, showToast } from '../app/util';
import '../styles/studio.css';
import { api, errorText } from './api';
import { showChoiceModal, showConfirmModal, showPromptModal } from './modal';
import { createConsolePanel } from './console-panel';
import {
  editorTheme,
  jsHighlight,
  smartBraceInputHandler,
  toggleSearchPanel,
} from './editor-config';
import { mountLayoutResizers } from './layout-resize';
import { QuickPick, type QuickPickItem } from './quick-pick';
import { SHORTCUT_GROUPS, keyLabel, shortcutText } from './shortcuts';
import { captureAndSaveThumbnail } from './thumbnail';
import { UI_ZOOM } from '../../shared/ui.mjs';

type Mode = 'code' | 'split' | 'full';

const MODE_KEY = '5ketch.mode';

function loadPrettierModules() {
  return Promise.all([
    import('prettier/standalone'),
    import('prettier/plugins/babel'),
    import('prettier/plugins/estree'),
  ]);
}
let prettierModules: ReturnType<typeof loadPrettierModules> | null = null;

function ensurePrettierModules(): ReturnType<typeof loadPrettierModules> {
  if (!prettierModules) prettierModules = loadPrettierModules();
  return prettierModules;
}

async function formatSourceText(source: string, cursorOffset: number) {
  const [prettier, babelModule, estreeModule] = await ensurePrettierModules();
  return prettier.formatWithCursor(source, {
    parser: 'babel',
    plugins: [babelModule.default, estreeModule.default],
    cursorOffset,
    printWidth: 100,
    tabWidth: 2,
    singleQuote: true,
    trailingComma: 'all',
  });
}

function cloneMeta(meta: SketchMeta): SketchMeta {
  return {
    ...meta,
    tags: [...meta.tags],
    libraries: [...meta.libraries],
    files: [...meta.files],
  };
}

function metaCore(meta: SketchMeta): string {
  return JSON.stringify({
    title: meta.title,
    createdAt: meta.createdAt,
    tags: meta.tags,
    license: meta.license,
    public: meta.public,
    showCode: meta.showCode,
    libraries: meta.libraries,
  });
}

function parseTags(value: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of value.split(',')) {
    const tag = raw.trim().replace(/^#+/, '').slice(0, 24).trim();
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 12) break;
  }
  return out;
}

function uniqueCodeName(base: string, existing: string[]): string {
  if (!existing.includes(base)) return base;
  const stem = base.replace(/\.js$/, '');
  let n = 2;
  while (existing.includes(`${stem}-${n}.js`)) n += 1;
  return `${stem}-${n}.js`;
}

function loadMode(): Mode {
  try {
    const value = localStorage.getItem(MODE_KEY);
    if (value === 'code' || value === 'split' || value === 'full') return value;
  } catch {
    // ignore
  }
  return 'split';
}

function storeMode(mode: Mode): void {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // ignore
  }
}

/**
 * Local-only studio: multi-file CodeMirror editor + asset/library/meta drawers
 * + isolated p5 iframe preview. Loaded dynamically only in dev mode.
 */
export async function createStudio(sketchId: string): Promise<View> {
  const [detail, registryResponse, assetLibraryResponse] = await Promise.all([
    api.getSketch(sketchId),
    api.listLibs(),
    api.listAssets(),
  ]);
  const id = detail.meta.id;

  let meta: SketchMeta = cloneMeta(detail.meta);
  let savedMeta: SketchMeta = cloneMeta(detail.meta);
  let registry: LibraryEntry[] = registryResponse.libraries.slice();
  let assets: AssetInfo[] = assetLibraryResponse.assets.slice();
  let assetFolders: string[] = assetLibraryResponse.folders.slice();
  let assetFolder = '';

  const buffers: Record<string, string> = {};
  const saved: Record<string, string> = {};
  for (const [name, content] of Object.entries(detail.files)) {
    buffers[name] = content;
    saved[name] = content;
  }
  for (const name of meta.files) {
    if (buffers[name] === undefined) buffers[name] = '';
    if (saved[name] === undefined) saved[name] = '';
  }

  let activeFile: string = meta.files[0];
  let mode: Mode = loadMode();
  let deleted = false;
  let renamingName: string | null = null;
  let renamingAsset: string | null = null;
  let renamingFolder: string | null = null;
  let draggingAssetPath: string | null = null;
  let draggingAssetKind: 'file' | 'folder' | null = null;
  let assetMenuEl: HTMLElement | null = null;
  let assetMenuCleanup: (() => void) | null = null;
  let assetMenuHighlightEl: HTMLElement | null = null;
  let statusSaving = false;
  let saveChain: Promise<boolean> = Promise.resolve(true);
  let metaSaveChain: Promise<boolean> = Promise.resolve(true);
  const states = new Map<string, EditorState>();
  let view!: EditorView;

  /* ------------------------------------------------------------------ *
   * DOM skeleton
   * ------------------------------------------------------------------ */
  const drawer = new Drawer();

  const assetFileInput = el('input', {
    type: 'file',
    multiple: true,
    class: 'hidden',
    'aria-label': 'Upload files',
  });
  assetFileInput.addEventListener('change', () => {
    const files = assetFileInput.files ? Array.from(assetFileInput.files) : [];
    assetFileInput.value = '';
    if (files.length) void handleUploadedFiles(files);
  });
  const assetDropVeilPath = el('span', { class: 'asset-drop-veil-path' });
  const assetDropVeil = el(
    'div',
    { class: 'asset-drop-veil hidden', 'aria-hidden': 'true' },
    icon('upload', 20),
    el('span', { class: 'asset-drop-veil-label' }, 'DROP TO UPLOAD'),
    assetDropVeilPath,
  );
  const libDropVeil = el(
    'div',
    { class: 'asset-drop-veil hidden', 'aria-hidden': 'true' },
    icon('upload', 20),
    el('span', { class: 'asset-drop-veil-label' }, 'DROP TO ADD LIBRARY'),
    el('span', { class: 'asset-drop-veil-path' }, '.js'),
  );
  drawer.el.append(assetFileInput, assetDropVeil, libDropVeil);

  const titleInput = el('input', {
    class: 'title-input',
    type: 'text',
    spellcheck: 'false',
    maxlength: '80',
    'aria-label': 'Sketch title',
  });
  titleInput.value = meta.title;
  const titleDirtyMark = el('span', { class: 'title-dirty', 'aria-hidden': 'true' }, '*');
  const titleMeasure = el('span', { class: 'title-measure', 'aria-hidden': 'true' });
  const titleBox = el('div', { class: 'title-field' }, titleInput, titleDirtyMark, titleMeasure);

  const panelNames: LocalPanel[] = ['meta', 'lib', 'files', 'set'];
  const panelTitles: Record<LocalPanel, string> = {
    meta: 'META',
    lib: 'LIBRARY',
    files: 'FILES',
    set: 'SETTINGS',
  };
  const panelIcons: Record<LocalPanel, IconName> = {
    meta: 'meta',
    lib: 'library',
    files: 'files',
    set: 'settings',
  };
  let lastPanel: LocalPanel = 'set';
  const drawerButtons = {} as Record<LocalPanel, HTMLButtonElement>;
  for (const name of panelNames) {
    const btn = el(
      'button',
      {
        class: `h-btn icon-btn${name === 'lib' ? ' accent-outline' : ''}`,
        type: 'button',
        'data-drawer': name,
        'aria-label': panelTitles[name],
      },
      icon(panelIcons[name], 18),
    );
    btn.addEventListener('click', () => togglePanel(name));
    drawerButtons[name] = btn;
  }
  drawer.onChange = (name) => {
    if (name && panelNames.includes(name as LocalPanel)) lastPanel = name as LocalPanel;
    for (const panelName of panelNames) {
      drawerButtons[panelName].classList.toggle('active', drawer.current === panelName);
    }
    if (drawer.current !== 'files') {
      hideFileDropUi();
      closeAssetMenu();
    }
    if (drawer.current !== 'lib') hideLibDropUi();
  };

  const tabbar = el('div', { class: 'tabbar', role: 'tablist', 'aria-label': 'Files' });
  const editorHost = el('div', { class: 'editor-host' });
  const consolePanel = createConsolePanel();
  const consoleResizer = el('div', {
    class: 'console-resizer',
    role: 'separator',
    'aria-orientation': 'horizontal',
    'aria-label': 'Resize console',
    'aria-valuemin': '8',
    'aria-valuemax': '60',
    'aria-valuenow': '20',
    tabindex: '0',
  });
  const editorPane = el('div', { class: 'editor-pane' }, tabbar, editorHost, consoleResizer, consolePanel.el);

  const previewFrame = createSketchFrame(`${meta.title} preview`);
  previewFrame.classList.add('preview-frame');
  previewFrame.src = devPreviewUrl();
  const previewPane = el('div', { class: 'preview-pane' }, previewFrame);

  let thumbnailBusy = false;
  async function captureThumbnail(): Promise<void> {
    if (thumbnailBusy) return;
    thumbnailBusy = true;
    try {
      await captureAndSaveThumbnail(id, previewFrame);
      showToast('THUMB_SAVED');
    } catch (error) {
      const code = error instanceof Error ? error.message : 'FAILED';
      showToast(`THUMB_ERR: ${code}`);
    } finally {
      thumbnailBusy = false;
    }
  }
  const onFrameMessage = (event: MessageEvent): void => {
    if (event.source !== previewFrame.contentWindow) return;
    const data = event.data as { type?: unknown } | null;
    if (!data || typeof data !== 'object') return;
    if (data.type === '5ketch:capture-shortcut') {
      void captureThumbnail();
      return;
    }
    consolePanel.receive(data);
  };
  window.addEventListener('message', onFrameMessage);
  const paneResizer = el('div', {
    class: 'pane-resizer',
    role: 'separator',
    'aria-orientation': 'vertical',
    'aria-label': 'Resize editor and preview',
    'aria-valuemin': '20',
    'aria-valuemax': '80',
    'aria-valuenow': '50',
    tabindex: '0',
  });
  const studioEl = el(
    'section',
    { class: `studio-view mode-${mode}`, 'aria-label': 'Studio' },
    editorPane,
    paneResizer,
    previewPane,
  );

  const layoutResizers = mountLayoutResizers({ studioEl, editorPane, paneResizer, consoleResizer });

  const header = el(
    'header',
    { class: 'header' },
    el(
      'div',
      { class: 'header-group left' },
      el(
        'button',
        {
          class: 'h-btn icon-btn',
          type: 'button',
          'aria-label': 'Back to gallery',
          onclick: () => {
            location.hash = '#/';
          },
        },
        icon('back', 18),
      ),
      titleBox,
    ),
    el(
      'div',
      { class: 'header-group right' },
      drawerButtons.meta,
      drawerButtons.lib,
      drawerButtons.files,
      drawerButtons.set,
    ),
  );

  const rootEl = el('div', {}, header, el('main', { class: 'workspace' }, studioEl), drawer.el);
  const quickPick = new QuickPick(rootEl);

  function panelTitle(name: LocalPanel): string {
    return panelTitles[name];
  }

  function togglePanel(name: LocalPanel): void {
    lastPanel = name;
    drawer.toggle(name, panelTitle(name), () => buildPanel(name));
  }

  function openPanel(name: LocalPanel): void {
    lastPanel = name;
    if (!drawer.isOpen(name)) drawer.open(name, panelTitle(name), buildPanel(name));
  }

  function toggleLastPanel(): void {
    if (drawer.current) drawer.close();
    else openPanel(lastPanel);
  }

  /* ------------------------------------------------------------------ *
   * Small helpers
   * ------------------------------------------------------------------ */
  function devPreviewUrl(): string {
    return previewUrl(`sketches/${id}/__preview.html`, true);
  }

  function fileDirty(name: string): boolean {
    return (buffers[name] ?? '') !== (saved[name] ?? '');
  }

  function filesDirty(): boolean {
    return meta.files.some(fileDirty);
  }

  function applyFileList(files: string[]): void {
    meta.files = [...files];
    savedMeta.files = [...files];
  }

  function addLoadedFile(name: string, content: string, files: string[]): void {
    saved[name] = content;
    buffers[name] = content;
    states.delete(name);
    applyFileList(files);
  }

  function metaDirty(): boolean {
    return metaCore(meta) !== metaCore(savedMeta);
  }

  function fitTitleWidth(): void {
    titleMeasure.textContent = titleInput.value || ' ';
    const width = titleMeasure.getBoundingClientRect().width / UI_ZOOM;
    titleInput.style.width = `${Math.min(320, Math.max(80, Math.ceil(width) + 13))}px`;
  }

  /** Show `*` on the header title while there are unsaved changes. */
  function updateStatus(): void {
    const unsaved = !deleted && (filesDirty() || metaDirty() || statusSaving);
    titleBox.classList.toggle('is-dirty', unsaved);
    titleInput.setAttribute('aria-label', unsaved ? 'Sketch title (unsaved changes)' : 'Sketch title');
    fitTitleWidth();
  }

  function refreshTabDirty(): void {
    for (const tab of tabbar.querySelectorAll<HTMLElement>('.file-tab')) {
      const name = tab.dataset.name;
      if (!name) continue;
      tab.classList.toggle('dirty', fileDirty(name));
    }
  }

  function refreshOpenPanel(name: LocalPanel): void {
    if (drawer.current === name) drawer.setContent(buildPanel(name));
  }

  function refreshLibsUi(): void {
    refreshOpenPanel('lib');
    updateStatus();
  }

  function refreshAssetsUi(): void {
    refreshOpenPanel('files');
  }

  function refreshMetaUi(): void {
    if (document.activeElement !== titleInput) titleInput.value = meta.title;
    refreshOpenPanel('meta');
    updateStatus();
  }

  /* ------------------------------------------------------------------ *
   * Editor + tabs
   * ------------------------------------------------------------------ */
  const editorExtensions: Extension[] = [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    history(),
    codeFolding({
      placeholderDOM: (_view, onclick) => {
        const span = document.createElement('span');
        span.textContent = '…';
        span.className = 'cm-foldPlaceholder';
        span.setAttribute('aria-label', 'Folded code');
        span.onclick = onclick;
        return span;
      },
    }),
    foldGutter({
      markerDOM: (open) => {
        const span = document.createElement('span');
        span.textContent = open ? '⌄' : '›';
        span.setAttribute('aria-label', open ? 'Fold line' : 'Unfold line');
        return span;
      },
    }),
    drawSelection(),
    dropCursor(),
    indentUnit.of('  '),
    EditorState.tabSize.of(2),
    indentOnInput(),
    bracketMatching(),
    smartBraceInputHandler,
    closeBrackets(),
    EditorState.allowMultipleSelections.of(true),
    javascript(),
    syntaxHighlighting(jsHighlight),
    search({ top: true }),
    highlightSelectionMatches(),
    editorTheme,
    keymap.of([
      {
        key: 'Mod-s',
        preventDefault: true,
        run: () => {
          void manualSave();
          return true;
        },
      },
      {
        key: 'Mod-Enter',
        preventDefault: true,
        run: () => {
          void runPreview();
          return true;
        },
      },
      {
        key: 'F2',
        preventDefault: true,
        run: () => {
          if (renamingName === null) startRename(activeFile);
          return true;
        },
      },
      { key: 'Alt-ArrowUp', preventDefault: true, run: moveLineUp },
      { key: 'Alt-ArrowDown', preventDefault: true, run: moveLineDown },
      { key: 'Shift-Alt-ArrowUp', preventDefault: true, run: copyLineUp },
      { key: 'Shift-Alt-ArrowDown', preventDefault: true, run: copyLineDown },
      { key: 'Mod-Shift-k', preventDefault: true, run: deleteLine },
      { key: 'Mod-/', preventDefault: true, run: toggleComment },
      { key: 'Shift-Alt-f', preventDefault: true, run: () => { void formatActiveFile(); return true; } },
      { key: 'Mod-f', preventDefault: true, scope: 'editor search-panel', run: toggleSearchPanel },
      { key: 'Mod-g', preventDefault: true, run: gotoLine },
      { key: 'Mod-d', preventDefault: true, run: selectNextOccurrence },
      { key: 'Mod-Shift-l', preventDefault: true, run: selectSelectionMatches },
      { key: 'F3', preventDefault: true, run: findNext, shift: findPrevious },
    ]),
    keymap.of([
      ...searchKeymap,
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...foldKeymap,
      indentWithTab,
    ]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        buffers[activeFile] = update.state.doc.toString();
        refreshTabDirty();
        updateStatus();
      }
    }),
  ];

  function getState(name: string): EditorState {
    let state = states.get(name);
    if (!state) {
      state = EditorState.create({ doc: buffers[name] ?? '', extensions: editorExtensions });
      states.set(name, state);
    }
    return state;
  }

  function switchFile(name: string): void {
    if (!meta.files.includes(name) || name === activeFile) return;
    states.set(activeFile, view.state);
    activeFile = name;
    view.setState(getState(name));
    renderTabs();
    updateStatus();
    view.focus();
  }

  function startRename(name: string): void {
    if (renamingName !== null || !meta.files.includes(name)) return;
    if (name !== activeFile) switchFile(name);
    renamingName = name;
    renderTabs();
  }

  async function commitRename(oldName: string, value: string): Promise<void> {
    const name = value.trim();
    if (!isCodeFileName(name)) {
      showToast('NAME_ERR');
      renderTabs();
      return;
    }
    if (name === oldName) {
      renderTabs();
      return;
    }
    if (meta.files.includes(name)) {
      showToast('NAME_EXISTS');
      renderTabs();
      return;
    }
    const linkedLibraries = linkedLibrariesForFile(oldName);
    try {
      const res = await api.renameFile(id, oldName, name);
      buffers[name] = buffers[oldName] ?? '';
      saved[name] = saved[oldName] ?? '';
      delete buffers[oldName];
      delete saved[oldName];
      const oldState = states.get(oldName);
      if (oldState) {
        states.delete(oldName);
        states.set(name, oldState);
      }
      if (activeFile === oldName) activeFile = name;
      applyFileList(res.meta.files);
      renderTabs();
      if (linkedLibraries.length > 0) {
        const previousLibraries = [...meta.libraries];
        const linkedIds = new Set(linkedLibraries.map((entry) => entry.id));
        meta.libraries = meta.libraries.filter((libId) => !linkedIds.has(libId));
        refreshLibsUi();
        updateStatus();
        const ok = await saveMetaNow();
        if (!ok) {
          meta.libraries = previousLibraries;
          refreshLibsUi();
          updateStatus();
          showToast(`RENAMED: ${name}`);
          return;
        }
        reloadPreview();
      }
      updateStatus();
      showToast(`RENAMED: ${name}`);
    } catch (error) {
      showToast(errorText(error, 'RENAME_ERR'));
      renderTabs();
    }
  }

  function renderTabs(): void {
    const fragment = document.createDocumentFragment();
    for (const name of meta.files) {
      const isActive = name === activeFile;
      const isDirty = fileDirty(name);
      const tab = el('div', {
        class: `file-tab${isActive ? ' active' : ''}${isDirty ? ' dirty' : ''}${renamingName === name ? ' renaming' : ''}`,
        'data-name': name,
        role: 'tab',
        'aria-selected': String(isActive),
      });

      if (renamingName === name) {
        const input = el('input', {
          class: 'tab-rename',
          type: 'text',
          spellcheck: 'false',
          'aria-label': 'Rename file',
        });
        input.value = name;
        let done = false;
        const finish = (commit: boolean): void => {
          if (done) return;
          done = true;
          const value = input.value;
          renamingName = null;
          if (!commit) {
            renderTabs();
            return;
          }
          void commitRename(name, value);
        };
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            finish(true);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            finish(false);
          } else {
            event.stopPropagation();
          }
        });
        input.addEventListener('blur', () => finish(true));
        input.addEventListener('click', (event) => event.stopPropagation());
        tab.append(input);
      } else {
        tab.append(el('span', { class: 'dirty-dot', 'aria-hidden': 'true' }));
        tab.append(el('span', { class: 'file-tab-name' }, name));
        tab.append(
          el(
            'button',
            {
              class: 'file-tab-close',
              type: 'button',
              'aria-label': `Delete ${name}`,
              onclick: (event: Event) => {
                event.stopPropagation();
                void deleteFile(name);
              },
            },
            icon('close', 15),
          ),
        );
      }

      tab.addEventListener('click', (event) => {
        if ((event.target as HTMLElement).closest('.file-tab-close, .tab-rename')) return;
        switchFile(name);
      });
      tab.addEventListener('dblclick', (event) => {
        if ((event.target as HTMLElement).closest('.file-tab-close, .tab-rename')) return;
        event.preventDefault();
        startRename(name);
      });
      tab.addEventListener('contextmenu', (event) => {
        if ((event.target as HTMLElement).closest('.file-tab-close, .tab-rename')) return;
        event.preventDefault();
        event.stopPropagation();
        openTabContextMenu(name, event.clientX, event.clientY, tab);
      });
      fragment.append(tab);
    }

    fragment.append(
      el(
        'button',
        { class: 'tab-add-btn', type: 'button', 'aria-label': 'New file', onclick: () => void addFile() },
        icon('plus', 14),
      ),
    );
    tabbar.replaceChildren(fragment);

    const renamingInput = tabbar.querySelector<HTMLInputElement>('.tab-rename');
    if (renamingInput) {
      renamingInput.focus();
      const dot = renamingInput.value.lastIndexOf('.js');
      renamingInput.setSelectionRange(0, dot > 0 ? dot : renamingInput.value.length);
    }
  }

  function openTabContextMenu(fileName: string, x: number, y: number, tab: HTMLElement): void {
    const libFileName = sanitizeLibFileName(fileName);
    const existing = findLibraryByFileName(registry, libFileName);
    const items: AssetMenuItemDef[] = [];
    if (!existing?.builtin) {
      items.push({
        label: existing ? 'UPDATE LIBRARY' : 'ADD TO LIBRARY',
        icon: 'library',
        action: () => void registerLibraryFromSketch(id, fileName),
      });
    }
    if (existing && !existing.builtin && !existing.retired) {
      items.push({
        label: 'REMOVE LIBRARY',
        icon: 'trash',
        action: () => void handleRemoveLibrary(existing),
      });
    }
    if (items.length === 0) return;
    openAssetMenu(x, y, items, tab, 'Tab actions');
  }

  async function addFile(): Promise<void> {
    try {
      const res = await api.createFile(id);
      addLoadedFile(res.name, res.content, res.meta.files);
      switchFile(res.name);
      showToast(`ADDED: ${res.name}`);
    } catch (error) {
      showToast(errorText(error, 'ADD_ERR'));
    }
  }

  async function removeFileTab(name: string): Promise<boolean> {
    if (meta.files.length <= 1) {
      showToast('LAST_FILE');
      return false;
    }
    const oldIndex = meta.files.indexOf(name);
    try {
      const res = await api.deleteFile(id, name);
      delete buffers[name];
      delete saved[name];
      states.delete(name);
      applyFileList(res.meta.files);
      if (activeFile === name) {
        const nextName = meta.files[Math.min(oldIndex, meta.files.length - 1)];
        activeFile = nextName;
        view.setState(getState(nextName));
      }
      renderTabs();
      updateStatus();
      return true;
    } catch (error) {
      showToast(errorText(error, 'DELETE_ERR'));
      return false;
    }
  }

  async function deleteFile(name: string): Promise<void> {
    if (meta.files.length <= 1) {
      showToast('LAST_FILE');
      return;
    }
    const linkedLibraries = linkedLibrariesForFile(name);
    if (linkedLibraries.length > 0) {
      let edited = false;
      for (const entry of linkedLibraries) {
        if (await localLibraryHasEdits(entry, name)) {
          edited = true;
          break;
        }
      }
      if (edited) {
        const discard = await showConfirmModal({
          title: 'DISCARD LOCAL CHANGES',
          message: `${name} has local changes that are not in the library snapshot. Deleting this file removes the local copy and discards those changes. It also turns off the library in this sketch.`,
          confirmLabel: 'DISCARD',
        });
        if (!discard) return;
      }
    } else {
      const dirty = fileDirty(name);
      const confirmed = await showConfirmModal({
        title: 'DELETE FILE',
        message: `Delete ${name}${dirty ? ' with unsaved changes' : ''}? This cannot be undone.`,
        confirmLabel: 'DELETE',
      });
      if (!confirmed) return;
    }
    if (!(await removeFileTab(name))) return;
    if (linkedLibraries.length > 0) {
      const previousLibraries = [...meta.libraries];
      const linkedIds = new Set(linkedLibraries.map((entry) => entry.id));
      meta.libraries = meta.libraries.filter((libId) => !linkedIds.has(libId));
      refreshLibsUi();
      updateStatus();
      const ok = await saveMetaNow();
      if (!ok) {
        meta.libraries = previousLibraries;
        refreshLibsUi();
        updateStatus();
        showToast(`DELETED: ${name}`);
        return;
      }
      reloadPreview();
    }
    showToast(`DELETED: ${name}`);
  }

  /* ------------------------------------------------------------------ *
   * Saving
   * ------------------------------------------------------------------ */
  async function doPersistMeta(): Promise<boolean> {
    const payload = cloneMeta(meta);
    try {
      const res = await api.saveMeta(id, payload);
      savedMeta = { ...cloneMeta(res.meta), files: [...meta.files] };
      // Merge server-normalized values only where the field has not changed since the request.
      if (meta.title === payload.title) meta.title = res.meta.title;
      if (meta.createdAt === payload.createdAt) meta.createdAt = res.meta.createdAt;
      if (JSON.stringify(meta.tags) === JSON.stringify(payload.tags)) meta.tags = [...res.meta.tags];
      if (meta.license === payload.license) meta.license = res.meta.license;
      if (JSON.stringify(meta.libraries) === JSON.stringify(payload.libraries)) {
        meta.libraries = [...res.meta.libraries];
      }
      meta.public = res.meta.public;
      meta.showCode = res.meta.showCode;
      refreshMetaUi();
      return true;
    } catch (error) {
      showToast(errorText(error, 'SAVE_ERR'));
      updateStatus();
      return false;
    }
  }

  function saveMetaNow(): Promise<boolean> {
    metaSaveChain = metaSaveChain.then(() => doPersistMeta());
    return metaSaveChain;
  }

  async function performSave(): Promise<boolean> {
    const dirtyFiles = meta.files.filter(fileDirty);
    if (dirtyFiles.length === 0 && !metaDirty()) return true;
    statusSaving = true;
    updateStatus();
    let ok = true;
    for (const name of dirtyFiles) {
      const content = buffers[name] ?? '';
      try {
        await api.saveFile(id, name, content);
        saved[name] = content;
      } catch (error) {
        ok = false;
        showToast(errorText(error, 'SAVE_ERR'));
        break;
      }
    }
    if (ok && metaDirty()) ok = await saveMetaNow();
    statusSaving = false;
    updateStatus();
    refreshTabDirty();
    return ok;
  }

  function saveAll(): Promise<boolean> {
    saveChain = saveChain.then(() => performSave());
    return saveChain;
  }

  async function formatDirtyFilesForSave(): Promise<boolean> {
    const dirtyFiles = meta.files.filter(fileDirty);
    if (dirtyFiles.length === 0) return true;
    let allFormatted = true;
    for (const name of dirtyFiles) {
      const isActive = name === activeFile;
      const source = isActive ? view.state.doc.toString() : (buffers[name] ?? '');
      const state = isActive ? view.state : states.get(name);
      const head = state ? state.selection.main.head : 0;
      try {
        const result = await formatSourceText(source, Math.min(head, source.length));
        if (result.formatted === source) continue;
        if (activeFile === name) {
          if (view.state.doc.toString() !== source) continue;
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: result.formatted },
            selection: { anchor: Math.min(result.cursorOffset, result.formatted.length) },
            scrollIntoView: true,
          });
        } else {
          buffers[name] = result.formatted;
          if (state) {
            states.set(
              name,
              state.update({
                changes: { from: 0, to: state.doc.length, insert: result.formatted },
                selection: { anchor: Math.min(result.cursorOffset, result.formatted.length) },
              }).state,
            );
          }
        }
      } catch (error) {
        console.warn('[5ketch] format on save failed', error);
        allFormatted = false;
      }
    }
    return allFormatted;
  }

  async function manualSave(): Promise<void> {
    const formatted = await formatDirtyFilesForSave();
    const ok = await saveAll();
    if (ok) showToast(formatted ? 'SAVED' : 'SAVED · FORMAT_ERR');
  }

  function reloadPreview(): void {
    consolePanel.clear();
    previewFrame.src = devPreviewUrl();
  }

  async function runPreview(): Promise<void> {
    const ok = await saveAll();
    if (!ok) return;
    reloadPreview();
    showToast('RUN');
  }

  let formatting = false;
  async function formatActiveFile(): Promise<void> {
    if (formatting) return;
    formatting = true;
    const targetFile = activeFile;
    const source = view.state.doc.toString();
    const head = view.state.selection.main.head;
    try {
      const result = await formatSourceText(source, head);
      if (!view.dom.isConnected || activeFile !== targetFile) return;
      if (view.state.doc.toString() !== source) {
        showToast('FORMAT_STALE');
        return;
      }
      if (result.formatted !== source) {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: result.formatted },
          selection: { anchor: Math.min(result.cursorOffset, result.formatted.length) },
          scrollIntoView: true,
        });
      }
      showToast('FORMATTED');
    } catch (error) {
      console.warn('[5ketch] format failed', error);
      showToast('FORMAT_ERR');
    } finally {
      formatting = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * Mode + header title / license
   * ------------------------------------------------------------------ */
  function setMode(next: Mode): void {
    mode = next;
    studioEl.classList.remove('mode-code', 'mode-split', 'mode-full');
    studioEl.classList.add(`mode-${next}`);
    storeMode(next);
    requestAnimationFrame(() => view.requestMeasure());
  }

  titleInput.addEventListener('input', () => {
    meta.title = titleInput.value;
    const field = drawer.body.querySelector<HTMLInputElement>('.meta-title-input');
    if (field && document.activeElement !== field) field.value = titleInput.value;
    updateStatus();
  });
  titleInput.addEventListener('blur', () => {
    meta.title = titleInput.value.trim() || 'untitled';
    titleInput.value = meta.title;
    updateStatus();
    void saveMetaNow();
  });
  titleInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      titleInput.blur();
    }
  });

  /* ------------------------------------------------------------------ *
   * Drawer panels
   * ------------------------------------------------------------------ */
  function buildPanel(name: LocalPanel): Node {
    switch (name) {
      case 'meta':
        return buildMetaPanel();
      case 'lib':
        return buildLibsPanel();
      case 'files':
        return buildAssetsPanel();
      case 'set':
        return buildSettingsPanel();
    }
  }

  function buildShortcutsPanel(): HTMLElement {
    const section = el('section', { class: 'shortcuts-section', 'aria-label': 'Keyboard shortcuts' });
    section.append(el('div', { class: 'drawer-section-label' }, 'SHORTCUTS'));
    for (const group of SHORTCUT_GROUPS) {
      const groupEl = el('div', { class: 'shortcut-group' }, el('div', { class: 'shortcut-group-title' }, group.title));
      for (const item of group.items) {
        const keys = el('span', { class: 'shortcut-keys' });
        item.keys.forEach((token, index) => {
          if (index > 0) keys.append(el('span', { class: 'shortcut-plus' }, '+'));
          keys.append(el('kbd', {}, keyLabel(token)));
        });
        groupEl.append(el('div', { class: 'shortcut-row' }, keys, el('span', { class: 'shortcut-row-label' }, item.label)));
      }
      section.append(groupEl);
    }
    return section;
  }

  function buildSettingsPanel(): HTMLElement {
    return el('div', { class: 'drawer-panel settings-panel' }, buildShortcutsPanel());
  }

  function metaToggleRow(
    label: string,
    get: () => boolean,
    set: (value: boolean) => void,
    toastPrefix: string,
  ): HTMLElement {
    const initial = get();
    const toggle = el('button', {
      class: `toggle-btn${initial ? ' on' : ''}`,
      type: 'button',
      role: 'switch',
      'aria-checked': String(initial),
      'aria-label': label,
    });
    toggle.addEventListener('click', () => {
      const next = !get();
      set(next);
      toggle.classList.toggle('on', next);
      toggle.setAttribute('aria-checked', String(next));
      updateStatus();
      void saveMetaNow().then((ok) => {
        if (ok) showToast(`${toastPrefix}: ${next ? 'ON' : 'OFF'}`);
      });
    });
    return el('div', { class: 'meta-toggle-row' }, el('span', { class: 'meta-toggle-title' }, label), toggle);
  }

  function buildMetaPanel(): HTMLElement {
    const panel = el('div', { class: 'drawer-panel meta-panel' });

    const section = (title: string): HTMLElement =>
      el(
        'section',
        { class: 'meta-section' },
        el('div', { class: 'drawer-section-label meta-section-label' }, title),
      );

    // --- SKETCH: editable metadata ----------------------------------------
    const sketchSection = section('SKETCH');

    const titleField = el('input', {
      class: 'meta-input meta-title-input',
      type: 'text',
      spellcheck: 'false',
      maxlength: '80',
      'aria-label': 'Title',
    });
    titleField.value = meta.title;
    titleField.addEventListener('input', () => {
      meta.title = titleField.value;
      if (titleInput.value !== titleField.value) titleInput.value = titleField.value;
      updateStatus();
    });
    titleField.addEventListener('blur', () => {
      meta.title = titleField.value.trim() || 'untitled';
      titleField.value = meta.title;
      if (titleInput.value !== meta.title) titleInput.value = meta.title;
      updateStatus();
      void saveMetaNow();
    });
    titleField.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        titleField.blur();
      }
    });
    sketchSection.append(
      el('label', { class: 'meta-field' }, el('span', { class: 'meta-label' }, 'TITLE'), titleField),
    );

    const dateField = el('input', {
      class: 'meta-input',
      type: 'date',
      value: meta.createdAt,
      'aria-label': 'Created date',
    });
    dateField.addEventListener('change', () => {
      if (!dateField.value) return;
      meta.createdAt = dateField.value;
      updateStatus();
      void saveMetaNow();
    });
    sketchSection.append(
      el('label', { class: 'meta-field' }, el('span', { class: 'meta-label' }, 'CREATED'), dateField),
    );

    const tagsField = el('input', {
      class: 'meta-input',
      type: 'text',
      spellcheck: 'false',
      'aria-label': 'Tags (comma separated)',
      placeholder: 'grid, generative',
    });
    tagsField.value = meta.tags.join(', ');
    tagsField.addEventListener('input', () => {
      meta.tags = parseTags(tagsField.value);
      updateStatus();
    });
    tagsField.addEventListener('blur', () => {
      meta.tags = parseTags(tagsField.value);
      tagsField.value = meta.tags.join(', ');
      void saveMetaNow();
    });
    tagsField.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        tagsField.blur();
      }
    });
    sketchSection.append(
      el('label', { class: 'meta-field' }, el('span', { class: 'meta-label' }, 'TAGS'), tagsField),
    );
    panel.append(sketchSection);

    // --- LICENSE: compact 2-column option grid ----------------------------
    const licenseOptions = el('div', { class: 'license-options', role: 'listbox', 'aria-label': 'License' });
    const licenseButtons = new Map<string, HTMLButtonElement>();
    for (const license of LICENSES) {
      const btn = el(
        'button',
        {
          class: `license-option${license.id === meta.license ? ' is-selected' : ''}`,
          type: 'button',
          role: 'option',
          'aria-selected': String(license.id === meta.license),
        },
        license.short,
      );
      btn.addEventListener('click', () => {
        if (meta.license === license.id) return;
        meta.license = license.id;
        for (const [optId, optionBtn] of licenseButtons) {
          optionBtn.classList.toggle('is-selected', optId === license.id);
          optionBtn.setAttribute('aria-selected', String(optId === license.id));
        }
        updateStatus();
        void saveMetaNow().then((ok) => {
          if (ok) showToast(`LICENSE: ${license.short}`);
        });
      });
      licenseButtons.set(license.id, btn);
      licenseOptions.append(btn);
    }
    const licenseSection = section('LICENSE');
    licenseSection.append(licenseOptions);
    panel.append(licenseSection);

    // --- Action rows: thumbnail + visibility (no heading, no helper text) --
    const shareSection = el('section', { class: 'meta-section' });
    shareSection.append(
      el(
        'div',
        { class: 'meta-toggle-row' },
        el('span', { class: 'meta-toggle-title' }, 'THUMBNAIL'),
        el(
          'button',
          {
            class: 'meta-icon-btn',
            type: 'button',
            'aria-label': 'Capture thumbnail',
            onclick: () => void captureThumbnail(),
          },
          icon('camera', 18),
        ),
      ),
    );
    shareSection.append(
      metaToggleRow(
        'PUBLIC',
        () => meta.public,
        (value) => {
          meta.public = value;
        },
        'PUBLIC',
      ),
    );
    shareSection.append(
      metaToggleRow(
        'CODE VIEW',
        () => meta.showCode,
        (value) => {
          meta.showCode = value;
        },
        'CODE',
      ),
    );
    panel.append(shareSection);

    // --- DANGER -----------------------------------------------------------
    panel.append(
      el(
        'button',
        {
          class: 'danger-btn',
          type: 'button',
          onclick: () => void handleDeleteSketch(),
        },
        el('span', {}, 'DELETE SKETCH'),
      ),
    );

    return panel;
  }

  async function handleDeleteSketch(): Promise<void> {
    const confirmed = await showConfirmModal({
      title: 'DELETE SKETCH',
      message: `Delete sketch "${meta.title}" (${id})? This cannot be undone.`,
      confirmLabel: 'DELETE',
    });
    if (!confirmed) return;
    try {
      await api.deleteSketch(id);
      deleted = true;
      showToast('DELETED');
      drawer.close();
      location.hash = '#/';
    } catch (error) {
      showToast(errorText(error, 'DELETE_ERR'));
    }
  }

  type LibraryBump = 'patch' | 'minor' | 'major';

  async function askLibraryBump(entry: LibraryEntry): Promise<LibraryBump | null> {
    const current = normalizeLibVersion(entry.version);
    const patch = bumpLibVersion(current, 'patch');
    const minor = bumpLibVersion(current, 'minor');
    const major = bumpLibVersion(current, 'major');
    const chosen = await showChoiceModal({
      title: 'UPDATE LIBRARY',
      message: `${entry.name} has changes. Current version: v${current}.\nChoose the next version:\nPATCH → v${patch}\nMINOR → v${minor}\nMAJOR → v${major}`,
      choices: [
        { value: 'patch', label: 'PATCH', primary: true },
        { value: 'minor', label: 'MINOR' },
        { value: 'major', label: 'MAJOR' },
      ],
    });
    return chosen === 'patch' || chosen === 'minor' || chosen === 'major' ? chosen : null;
  }

  function libraryVersionLabel(entry: LibraryEntry): string {
    return `v${normalizeLibVersion(entry.version)}`;
  }

  function promptLibraryVersion(entry: LibraryEntry): void {
    void (async () => {
      const input = await showPromptModal({
        title: 'SET VERSION',
        message: `Version for ${entry.name} (MAJOR.MINOR.PATCH)`,
        initialValue: normalizeLibVersion(entry.version),
        confirmLabel: 'SET',
      });
      if (input === null) return;
      const version = input.trim().replace(/^v/i, '');
      if (!isLibVersion(version)) {
        showToast('VERSION_ERR');
        return;
      }
      try {
        const res = await api.setLibraryVersion(entry.id, version);
        registry = res.registry.libraries;
        refreshLibsUi();
        showToast(`LIB_VERSION: ${res.entry.name} ${libraryVersionLabel(res.entry)}`);
      } catch (error) {
        showToast(errorText(error, 'VERSION_ERR'));
      }
    })();
  }

  function buildLibsPanel(): HTMLElement {
    const panel = el('div', { class: 'drawer-panel libs-panel' });

    panel.addEventListener('dragover', (event) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      libDropVeil.classList.remove('hidden');
    });
    panel.addEventListener('dragleave', (event) => {
      if (!dragHasFiles(event)) return;
      const next = event.relatedTarget;
      if (next instanceof Node && panel.contains(next)) return;
      hideLibDropUi();
    });
    panel.addEventListener('drop', (event) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const files = event.dataTransfer ? Array.from(event.dataTransfer.files) : [];
      hideLibDropUi();
      if (files.length) void uploadDroppedLibraries(files);
    });

    for (const entry of registry) {
      const enabled = meta.libraries.includes(entry.id);
      if (entry.builtin) continue;
      // Retired libraries stay available to sketches that already enabled them,
      // but are hidden from other sketches' LIB lists.
      if (entry.retired && !enabled) continue;
      const check = el('input', {
        class: 'lib-check',
        type: 'checkbox',
        'aria-label': `Enable ${entry.name}`,
      });
      check.checked = enabled;
      check.addEventListener('change', () => {
        const desired = check.checked;
        check.disabled = true;
        void toggleLibrary(entry.id, desired).finally(() => {
          if (check.isConnected) check.disabled = false;
        });
      });
      const row = el(
        'div',
        { class: 'lib-row' },
        check,
        el(
          'span',
          {
            class: `lib-row-name ${enabled ? 'on' : 'off'}`,
          },
          entry.name,
        ),
        el('span', { class: 'lib-row-version' }, libraryVersionLabel(entry)),
      );
      row.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const menuItems: AssetMenuItemDef[] = [
          { label: 'SET VERSION', icon: 'edit', action: () => promptLibraryVersion(entry) },
        ];
        if (!entry.retired) {
          menuItems.push({ label: 'REMOVE', icon: 'trash', action: () => void handleRemoveLibrary(entry) });
        }
        openAssetMenu(event.clientX, event.clientY, menuItems, row, 'Library actions');
      });
      panel.append(row);
    }

    return panel;
  }

  async function registerLibraryFromSketch(
    sketchId: string,
    fileName: string,
    bump?: LibraryBump,
  ): Promise<boolean> {
    try {
      if (sketchId === id && filesDirty()) {
        const savedOk = await saveAll();
        if (!savedOk) return false;
      }
      let bumpChoice: LibraryBump = bump ?? 'patch';
      if (!bump) {
        const existing = findLibraryByFileName(registry, sanitizeLibFileName(fileName));
        if (existing && !existing.builtin && sketchId === id) {
          const incoming = buffers[fileName] ?? '';
          let current: string | null = null;
          try {
            current = await fetchLibrarySourceText(existing);
          } catch {
            current = null;
          }
          if (current !== null && incoming !== current) {
            const choice = await askLibraryBump(existing);
            if (!choice) return false;
            bumpChoice = choice;
          }
        }
      }
      const res = await api.addLibraryFromSketch(sketchId, fileName, bumpChoice);
      registry = res.registry.libraries;
      if (!res.changed) {
        refreshLibsUi();
        showToast(`LIB_UNCHANGED: ${res.entry.name} ${libraryVersionLabel(res.entry)}`);
        return true;
      }
      const wasEnabled = res.updated && !res.entry.builtin && meta.libraries.includes(res.entry.id);
      refreshLibsUi();
      showToast(
        `${res.updated ? 'LIB_UPDATED' : 'LIB_ADD'}: ${res.entry.name} ${libraryVersionLabel(res.entry)}`,
      );
      if (wasEnabled) reloadPreview();
      return true;
    } catch (error) {
      showToast(errorText(error, 'LIB_ERR'));
      return false;
    }
  }

  async function uploadDroppedLibraries(files: File[]): Promise<void> {
    let uploaded = 0;
    for (const file of files) {
      if (!/\.js$/i.test(file.name)) continue;
      uploaded += 1;
      await uploadLibraryFile(file);
    }
    if (uploaded === 0) showToast('LIB_ERR');
  }

  async function uploadLibraryFile(file: File, bump?: LibraryBump): Promise<void> {
    let bumpChoice: LibraryBump = bump ?? 'patch';
    if (!bump) {
      const existing = findLibraryByFileName(registry, sanitizeLibFileName(file.name));
      if (existing && !existing.builtin) {
        let incoming: string | null = null;
        try {
          incoming = await file.text();
        } catch {
          incoming = null;
        }
        if (incoming !== null) {
          let current: string | null = null;
          try {
            current = await fetchLibrarySourceText(existing);
          } catch {
            current = null;
          }
          if (current !== null && incoming !== current) {
            const choice = await askLibraryBump(existing);
            if (!choice) return;
            bumpChoice = choice;
          }
        }
      }
    }
    try {
      const res = await api.uploadLibrary(file, bumpChoice);
      registry = res.registry.libraries;
      if (!res.changed) {
        refreshLibsUi();
        showToast(`LIB_UNCHANGED: ${res.entry.name} ${libraryVersionLabel(res.entry)}`);
        return;
      }
      const wasEnabled = res.updated && !res.entry.builtin && meta.libraries.includes(res.entry.id);
      refreshLibsUi();
      showToast(
        `${res.updated ? 'LIB_UPDATED' : 'LIB_ADD'}: ${res.entry.name} ${libraryVersionLabel(res.entry)}`,
      );
      if (wasEnabled) reloadPreview();
    } catch (error) {
      showToast(errorText(error, 'LIB_ERR'));
    }
  }

  function isLocalLibraryEntry(entry: LibraryEntry): boolean {
    return Boolean(entry.src && entry.src.startsWith('libs/'));
  }

  function linkedLibrariesForFile(name: string): LibraryEntry[] {
    return registry.filter(
      (entry) =>
        !entry.builtin &&
        isLocalLibraryEntry(entry) &&
        meta.libraries.includes(entry.id) &&
        localLibraryMatchesFile(entry, name),
    );
  }

  function findLocalLibraryFile(entry: LibraryEntry): string | null {
    if (!isLocalLibraryEntry(entry)) return null;
    for (const file of meta.files) {
      if (localLibraryMatchesFile(entry, file)) return file;
    }
    return null;
  }

  async function fetchLibrarySourceText(entry: LibraryEntry): Promise<string> {
    if (!entry.src || !entry.src.startsWith('libs/')) throw new Error('NO_LOCAL_SOURCE');
    const res = await fetch(previewUrl(entry.src), { cache: 'no-store' });
    if (!res.ok) throw new Error(`LIB_${res.status}`);
    return res.text();
  }

  async function ensureLibraryLocalCopy(entry: LibraryEntry): Promise<boolean> {
    // Remote URL libraries cannot be copied into sketch files; they stay shared.
    if (!entry.src || !entry.src.startsWith('libs/')) return true;
    if (findLocalLibraryFile(entry)) return true;
    const fileName = localLibraryFileName(entry);
    if (!isCodeFileName(fileName)) {
      showToast('LIB_ERR');
      return false;
    }
    try {
      const content = await fetchLibrarySourceText(entry);
      const res = await api.createFile(id, { name: fileName, content });
      addLoadedFile(res.name, res.content, res.meta.files);
      renderTabs();
      updateStatus();
      return true;
    } catch (error) {
      showToast(errorText(error, 'LIB_ERR'));
      return false;
    }
  }

  async function localLibraryHasEdits(entry: LibraryEntry, localFile: string): Promise<boolean> {
    if (fileDirty(localFile)) return true;
    try {
      const shared = await fetchLibrarySourceText(entry);
      return (saved[localFile] ?? buffers[localFile] ?? '') !== shared;
    } catch {
      return true;
    }
  }

  async function toggleLibrary(libId: string, enable?: boolean): Promise<void> {
    const entry = registry.find((item) => item.id === libId);
    if (!entry || entry.builtin) return;
    const wasEnabled = meta.libraries.includes(libId);
    const desired = enable ?? !wasEnabled;
    if (desired === wasEnabled) {
      refreshLibsUi();
      return;
    }
    if (desired) {
      const copied = await ensureLibraryLocalCopy(entry);
      if (!copied) {
        refreshLibsUi();
        return;
      }
      meta.libraries = [...meta.libraries, libId];
    } else {
      const localFile = findLocalLibraryFile(entry);
      if (localFile) {
        const edited = await localLibraryHasEdits(entry, localFile);
        if (edited) {
          const discard = await showConfirmModal({
            title: 'DISCARD LOCAL CHANGES',
            message: `${localFile} has local changes that are not in the library snapshot. Unchecking removes this local copy and discards those changes.`,
            confirmLabel: 'DISCARD',
          });
          if (!discard) {
            refreshLibsUi();
            return;
          }
        }
        const removed = await removeFileTab(localFile);
        if (!removed) {
          refreshLibsUi();
          return;
        }
      }
      meta.libraries = meta.libraries.filter((value) => value !== libId);
    }
    refreshLibsUi();
    const ok = await saveMetaNow();
    if (!ok) {
      meta.libraries = wasEnabled
        ? [...new Set([...meta.libraries, libId])]
        : meta.libraries.filter((value) => value !== libId);
      refreshLibsUi();
      return;
    }
    refreshLibsUi();
    showToast(`LIB: ${entry.name} ${desired ? 'ON' : 'OFF'}`);
    reloadPreview();
  }

  async function handleRemoveLibrary(entry: LibraryEntry): Promise<boolean> {
    if (entry.builtin) return false;
    const confirmed = await showConfirmModal({
      title: 'REMOVE LIBRARY',
      message: `Remove "${entry.name}" from the library list? Sketches already using it keep their snapshot.`,
      confirmLabel: 'REMOVE',
    });
    if (!confirmed) return false;
    try {
      const res = await api.deleteLibrary(entry.id);
      registry = res.registry.libraries;
      refreshLibsUi();
      showToast(res.retired ? `LIB_DEL: ${entry.name} (kept ${res.usedBy})` : `LIB_DEL: ${entry.name}`);
      return true;
    } catch (error) {
      showToast(errorText(error, 'LIB_ERR'));
      return false;
    }
  }

  async function reloadAssetLibrary(): Promise<void> {
    const library = await api.listAssets();
    assetFolders = library.folders;
    assets = library.assets;
    if (assetFolder !== '' && !assetFolders.includes(assetFolder)) {
      let parent = assetParent(assetFolder);
      while (parent !== '' && !assetFolders.includes(parent)) parent = assetParent(parent);
      assetFolder = parent;
    }
    refreshAssetsUi();
  }

  function setAssetFolder(path: string): void {
    assetFolder = path;
    refreshAssetsUi();
  }

  function applyAssetReferenceUpdates(
    updated: Array<{ sketchId: string; file: string; content: string }>,
  ): boolean {
    let currentChanged = false;
    let activeChanged = false;
    for (const item of updated) {
      if (item.sketchId !== id || !meta.files.includes(item.file)) continue;
      buffers[item.file] = item.content;
      saved[item.file] = item.content;
      states.delete(item.file);
      currentChanged = true;
      if (item.file === activeFile) activeChanged = true;
    }
    if (activeChanged) {
      view.setState(getState(activeFile));
      renderTabs();
      updateStatus();
    }
    return currentChanged;
  }

  function assetRenameRow(currentPath: string, kind: 'file' | 'folder'): HTMLElement {
    const input = el('input', {
      class: 'asset-rename-input',
      type: 'text',
      spellcheck: 'false',
      'aria-label': kind === 'folder' ? `Rename or move folder ${currentPath}` : `Rename or move ${currentPath}`,
    });
    input.value = currentPath;
    let done = false;
    const finish = (commit: boolean): void => {
      if (done) return;
      done = true;
      const value = input.value;
      if (!commit) {
        if (kind === 'folder') renamingFolder = null;
        else renamingAsset = null;
        refreshAssetsUi();
        return;
      }
      if (kind === 'folder') void commitFolderRename(currentPath, value);
      else void commitAssetRename(currentPath, value);
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        finish(true);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      } else {
        event.stopPropagation();
      }
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', (event) => event.stopPropagation());
    return el('div', { class: 'asset-row asset-row-editing' }, input);
  }

  function closeAssetMenu(): void {
    if (assetMenuCleanup) {
      assetMenuCleanup();
      assetMenuCleanup = null;
    }
    assetMenuEl?.remove();
    assetMenuEl = null;
    assetMenuHighlightEl?.classList.remove('is-context-target');
    assetMenuHighlightEl = null;
  }

  interface AssetMenuItemDef {
    label: string;
    icon: IconName;
    action: () => void;
  }

  function openAssetMenu(
    x: number,
    y: number,
    items: AssetMenuItemDef[],
    highlight: HTMLElement | null = null,
    ariaLabel = 'Asset actions',
  ): void {
    closeAssetMenu();
    assetMenuHighlightEl = highlight;
    highlight?.classList.add('is-context-target');
    const menu = el('div', { class: 'asset-menu', role: 'menu', 'aria-label': ariaLabel });
    for (const def of items) {
      menu.append(
        el(
          'button',
          {
            class: 'asset-menu-item',
            type: 'button',
            role: 'menuitem',
            onclick: () => {
              closeAssetMenu();
              def.action();
            },
          },
          icon(def.icon, 15),
          el('span', {}, def.label),
        ),
      );
    }
    document.body.append(menu);
    const rect = menu.getBoundingClientRect();
    const viewWidth = window.innerWidth / UI_ZOOM;
    const viewHeight = window.innerHeight / UI_ZOOM;
    const menuWidth = rect.width / UI_ZOOM;
    const menuHeight = rect.height / UI_ZOOM;
    menu.style.left = `${Math.max(4, Math.min(x / UI_ZOOM, viewWidth - menuWidth - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y / UI_ZOOM, viewHeight - menuHeight - 4))}px`;
    assetMenuEl = menu;

    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && menu.contains(event.target)) return;
      closeAssetMenu();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeAssetMenu();
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('.asset-menu-item'));
      if (items.length === 0) return;
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = current < 0 ? (delta > 0 ? 0 : items.length - 1) : (current + delta + items.length) % items.length;
      items[next].focus();
    };
    const onDismiss = (): void => closeAssetMenu();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('blur', onDismiss);
    assetMenuCleanup = () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('blur', onDismiss);
    };
    menu.querySelector<HTMLButtonElement>('.asset-menu-item')?.focus();
  }

  function triggerAssetUpload(): void {
    assetFileInput.value = '';
    assetFileInput.click();
  }

  function dragHasFiles(event: DragEvent): boolean {
    return Boolean(event.dataTransfer && Array.from(event.dataTransfer.types).includes('Files'));
  }

  function hideFileDropUi(): void {
    assetDropVeil.classList.add('hidden');
    for (const node of drawer.body.querySelectorAll('.is-drop-target')) {
      node.classList.remove('is-drop-target');
    }
  }

  function hideLibDropUi(): void {
    libDropVeil.classList.add('hidden');
  }

  function clearAssetDragState(): void {
    draggingAssetPath = null;
    draggingAssetKind = null;
    for (const node of drawer.body.querySelectorAll('.is-drop-target, .is-dragging')) {
      node.classList.remove('is-drop-target', 'is-dragging');
    }
  }

  function startAssetDrag(event: DragEvent, path: string, kind: 'file' | 'folder'): void {
    if (renamingAsset !== null || renamingFolder !== null) {
      event.preventDefault();
      return;
    }
    draggingAssetPath = path;
    draggingAssetKind = kind;
    const source = event.currentTarget;
    if (source instanceof HTMLElement) source.classList.add('is-dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      try {
        event.dataTransfer.setData('application/x-5ketch-asset', `assets/${path}`);
      } catch {
        // ignore
      }
    }
  }

  function endAssetDrag(): void {
    clearAssetDragState();
  }

  /** Returns the destination path for dropping the dragged item into folderPath, or null when it is a no-op/unsafe. */
  function assetDropTargetPath(folderPath: string): string | null {
    if (!draggingAssetPath) return null;
    const base = assetBaseName(draggingAssetPath);
    const target = folderPath ? `${folderPath}/${base}` : base;
    if (target === draggingAssetPath) return null;
    if (folderPath === assetParent(draggingAssetPath)) return null;
    if (
      draggingAssetKind === 'folder' &&
      (folderPath === draggingAssetPath || folderPath.startsWith(`${draggingAssetPath}/`))
    ) {
      return null;
    }
    return target;
  }

  function attachAssetDropTarget(target: HTMLElement, folderPath: string, highlight: HTMLElement): void {
    target.addEventListener('dragover', (event) => {
      if (!draggingAssetPath) {
        // OS files dropped on a folder row / breadcrumb upload into that folder.
        if (!dragHasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        hideFileDropUi();
        highlight.classList.add('is-drop-target');
        return;
      }
      if (!assetDropTargetPath(folderPath)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      highlight.classList.add('is-drop-target');
    });
    target.addEventListener('dragleave', (event) => {
      if (!draggingAssetPath && !dragHasFiles(event)) return;
      const next = event.relatedTarget;
      if (next instanceof Node && target.contains(next)) return;
      highlight.classList.remove('is-drop-target');
    });
    target.addEventListener('drop', (event) => {
      if (!draggingAssetPath) {
        if (!dragHasFiles(event)) return;
        event.preventDefault();
        event.stopPropagation();
        const files = event.dataTransfer ? Array.from(event.dataTransfer.files) : [];
        hideFileDropUi();
        if (files.length) void handleUploadedFiles(files, folderPath);
        return;
      }
      const source = draggingAssetPath;
      const targetPath = assetDropTargetPath(folderPath);
      event.preventDefault();
      event.stopPropagation();
      clearAssetDragState();
      if (targetPath) void moveAssetInto(source, targetPath);
    });
  }

  function referenceSuffix(count: number): string {
    return count > 0 ? ` · ${count} REF${count === 1 ? '' : 'S'}` : '';
  }

  async function renameAssetThroughApi(
    from: string,
    to: string,
    toastPrefix: 'MOVED' | 'RENAMED',
    errorCode: 'MOVE_ERR' | 'RENAME_ERR',
    adjustCurrentFolder: boolean,
  ): Promise<void> {
    try {
      const res = await api.renameAsset(from, to);
      const currentChanged = applyAssetReferenceUpdates(res.referencesUpdated);
      if (adjustCurrentFolder && (assetFolder === from || assetFolder.startsWith(`${from}/`))) {
        assetFolder = res.to + assetFolder.slice(from.length);
      }
      await reloadAssetLibrary();
      if (currentChanged) reloadPreview();
      showToast(`${toastPrefix}: ${res.to}${referenceSuffix(res.referenceCount)}`);
    } catch (error) {
      showToast(errorText(error, errorCode));
      refreshAssetsUi();
    }
  }

  async function moveAssetInto(source: string, target: string): Promise<void> {
    if (!(await saveAll())) return;
    await renameAssetThroughApi(source, target, 'MOVED', 'MOVE_ERR', true);
  }

  function buildAssetsPanel(): HTMLElement {
    const panel = el('div', { class: 'drawer-panel assets-panel' });
    if (renamingAsset !== null && !assets.some((asset) => asset.path === renamingAsset)) renamingAsset = null;
    if (renamingFolder !== null && !assetFolders.includes(renamingFolder)) renamingFolder = null;
    if (assetFolder !== '' && !assetFolders.includes(assetFolder)) {
      let parent = assetParent(assetFolder);
      while (parent !== '' && !assetFolders.includes(parent)) parent = assetParent(parent);
      assetFolder = parent;
    }
    const folderLabel = assetFolder ? `assets/${assetFolder}/` : 'assets/';

    // Empty space context menu (NEW FOLDER / UPLOAD) — Finder-like.
    panel.addEventListener('contextmenu', (event) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('.asset-row, .asset-crumbs, .asset-rename-input, input')) return;
      event.preventDefault();
      openAssetMenu(event.clientX, event.clientY, [
        { label: 'NEW FOLDER', icon: 'files', action: () => void promptNewFolder() },
        { label: 'UPLOAD', icon: 'upload', action: () => triggerAssetUpload() },
      ]);
    });

    // External files dropped on empty space upload into the current folder.
    panel.addEventListener('dragover', (event) => {
      if (draggingAssetPath || !dragHasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      hideFileDropUi();
      assetDropVeilPath.textContent = folderLabel;
      assetDropVeil.classList.remove('hidden');
    });
    panel.addEventListener('dragleave', (event) => {
      if (draggingAssetPath || !dragHasFiles(event)) return;
      const next = event.relatedTarget;
      if (next instanceof Node && panel.contains(next)) return;
      hideFileDropUi();
    });
    panel.addEventListener('drop', (event) => {
      if (draggingAssetPath || !dragHasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const files = event.dataTransfer ? Array.from(event.dataTransfer.files) : [];
      hideFileDropUi();
      if (files.length) void handleUploadedFiles(files, assetFolder);
    });

    // Folder breadcrumb: ASSETS / images / ui
    const crumbs = el('nav', { class: 'asset-crumbs', 'aria-label': 'Asset folders' });
    const rootCrumb = el(
      'button',
      {
        class: `asset-crumb${assetFolder === '' ? ' is-current' : ''}`,
        type: 'button',
        onclick: () => setAssetFolder(''),
      },
      'ASSETS',
    );
    attachAssetDropTarget(rootCrumb, '', rootCrumb);
    crumbs.append(rootCrumb);
    if (assetFolder !== '') {
      let acc = '';
      for (const part of assetFolder.split('/')) {
        acc = acc ? `${acc}/${part}` : part;
        const targetPath = acc;
        crumbs.append(el('span', { class: 'asset-crumb-sep', 'aria-hidden': 'true' }, '/'));
        const crumb = el(
          'button',
          {
            class: `asset-crumb${targetPath === assetFolder ? ' is-current' : ''}`,
            type: 'button',
            onclick: () => setAssetFolder(targetPath),
          },
          part,
        );
        attachAssetDropTarget(crumb, targetPath, crumb);
        crumbs.append(crumb);
      }
    }
    panel.append(crumbs);

    const childFolders = assetFolders.filter((folder) => assetParent(folder) === assetFolder);
    const childAssets = assets.filter((asset) => assetParent(asset.path) === assetFolder);

    for (const folderPath of childFolders) {
      if (renamingFolder === folderPath) {
        panel.append(assetRenameRow(folderPath, 'folder'));
        continue;
      }
      const folderName = assetBaseName(folderPath);
      const folderOpen = el(
        'button',
        {
          class: 'asset-folder-open',
          type: 'button',
          draggable: 'true',
          'aria-label': `Open folder ${folderPath}`,
          onclick: () => setAssetFolder(folderPath),
        },
        icon('files', 15),
        el('span', { class: 'asset-name' }, folderName),
      );
      folderOpen.addEventListener('dragstart', (event) => startAssetDrag(event, folderPath, 'folder'));
      folderOpen.addEventListener('dragend', endAssetDrag);
      const folderRow = el('div', { class: 'asset-row asset-folder-row' }, folderOpen);
      folderRow.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        event.stopPropagation();
        openAssetMenu(
          event.clientX,
          event.clientY,
          [
            { label: 'RENAME', icon: 'edit', action: () => startFolderRename(folderPath) },
            { label: 'DELETE', icon: 'trash', action: () => void handleDeleteFolder(folderPath) },
          ],
          folderRow,
        );
      });
      attachAssetDropTarget(folderRow, folderPath, folderOpen);
      panel.append(folderRow);
    }

    for (const asset of childAssets) {
      if (renamingAsset === asset.path) {
        panel.append(assetRenameRow(asset.path, 'file'));
        continue;
      }
      const assetRef = `assets/${asset.path}`;
      const nameEl = el(
        'span',
        {
          class: 'asset-name',
          draggable: 'true',
        },
        asset.name,
      );
      nameEl.addEventListener('dblclick', () => startAssetRename(asset.path));
      nameEl.addEventListener('dragstart', (event) => startAssetDrag(event, asset.path, 'file'));
      nameEl.addEventListener('dragend', endAssetDrag);
      const assetRowEl = el('div', { class: 'asset-row' }, nameEl);
      assetRowEl.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        event.stopPropagation();
        openAssetMenu(
          event.clientX,
          event.clientY,
          [
            { label: 'RENAME', icon: 'edit', action: () => startAssetRename(asset.path) },
            {
              label: 'COPY PATH',
              icon: 'copy',
              action: () => {
                void copyToClipboard(assetRef).then((ok) => showToast(ok ? `COPIED: ${assetRef}` : 'COPY_ERR'));
              },
            },
            { label: 'DELETE', icon: 'trash', action: () => void handleDeleteAsset(asset) },
          ],
          assetRowEl,
        );
      });
      panel.append(assetRowEl);
    }

    if (childFolders.length === 0 && childAssets.length === 0) {
      panel.append(el('div', { class: 'empty-row' }, assetFolder ? 'EMPTY FOLDER' : 'NO ASSETS'));
    }
    return panel;
  }

  function startAssetRename(path: string): void {
    if (renamingAsset !== null || renamingFolder !== null) return;
    renamingAsset = path;
    refreshAssetsUi();
    const input = drawer.body.querySelector<HTMLInputElement>('.asset-rename-input');
    if (!input) return;
    input.focus();
    const base = assetBaseName(path);
    const start = path.length - base.length;
    const dot = base.lastIndexOf('.');
    input.setSelectionRange(start, start + (dot > 0 ? dot : base.length));
  }

  function startFolderRename(path: string): void {
    if (renamingAsset !== null || renamingFolder !== null) return;
    renamingFolder = path;
    refreshAssetsUi();
    const input = drawer.body.querySelector<HTMLInputElement>('.asset-rename-input');
    if (!input) return;
    input.focus();
    input.setSelectionRange(path.length - assetBaseName(path).length, path.length);
  }

  async function commitAssetRename(oldPath: string, rawValue: string): Promise<void> {
    renamingAsset = null;
    const target = rawValue.trim().replace(/^assets\//, '');
    if (!target || target === oldPath) {
      refreshAssetsUi();
      return;
    }
    if (!(await saveAll())) {
      refreshAssetsUi();
      return;
    }
    await renameAssetThroughApi(oldPath, target, 'RENAMED', 'RENAME_ERR', false);
  }

  async function commitFolderRename(oldPath: string, rawValue: string): Promise<void> {
    renamingFolder = null;
    const target = rawValue.trim().replace(/^assets\//, '').replace(/\/+$/, '');
    if (!target || target === oldPath) {
      refreshAssetsUi();
      return;
    }
    if (!(await saveAll())) {
      refreshAssetsUi();
      return;
    }
    await renameAssetThroughApi(oldPath, target, 'RENAMED', 'RENAME_ERR', true);
  }

  async function promptNewFolder(): Promise<void> {
    const parentLabel = assetFolder ? `assets/${assetFolder}/` : 'assets/';
    const name = await showPromptModal({
      title: 'NEW FOLDER',
      message: `Folder name in ${parentLabel}`,
      confirmLabel: 'CREATE',
    });
    if (name === null) return;
    const value = name.trim();
    if (!value) return;
    const target = assetFolder ? `${assetFolder}/${value}` : value;
    try {
      const created = await api.createAssetFolder(target);
      assetFolder = created.path;
      await reloadAssetLibrary();
      showToast(`FOLDER: ${created.path}`);
    } catch (error) {
      showToast(errorText(error, 'FOLDER_ERR'));
    }
  }

  function usageConfirmLines(usage: AssetUsage, header: string): string[] {
    const lines = [header];
    if (usage.total > 0) {
      lines.push('', `Used in ${usage.total} sketch${usage.total === 1 ? '' : 'es'}:`);
      for (const item of usage.usedBy) {
        lines.push(`- ${item.title} (${item.files.join(', ')}${item.count > 1 ? ` ×${item.count}` : ''})`);
      }
      lines.push('', 'Deleting this can break these references.');
    }
    return lines;
  }

  async function handleDeleteAsset(asset: AssetInfo): Promise<void> {
    if (!(await saveAll())) return;
    try {
      const usage = await api.getAssetUsage(asset.path);
      const confirmed = await showConfirmModal({
        title: 'DELETE ASSET',
        message: usageConfirmLines(usage, `Delete assets/${asset.path}?`).join('\n'),
        confirmLabel: 'DELETE',
      });
      if (!confirmed) return;
      await api.deleteAsset(asset.path);
      await reloadAssetLibrary();
      if (usage.usedBy.some((item) => item.id === id)) reloadPreview();
      showToast(`DELETED: ${asset.path}`);
    } catch (error) {
      showToast(errorText(error, 'DELETE_ERR'));
    }
  }

  async function handleDeleteFolder(folderPath: string): Promise<void> {
    if (!(await saveAll())) return;
    try {
      const usage = await api.getAssetUsage(folderPath);
      const count = assets.filter((asset) => asset.path.startsWith(`${folderPath}/`)).length;
      const header = `Delete folder assets/${folderPath}/ (${count} file${count === 1 ? '' : 's'})?`;
      const confirmed = await showConfirmModal({
        title: 'DELETE FOLDER',
        message: usageConfirmLines(usage, header).join('\n'),
        confirmLabel: 'DELETE',
      });
      if (!confirmed) return;
      await api.deleteAsset(folderPath);
      if (assetFolder === folderPath || assetFolder.startsWith(`${folderPath}/`)) {
        assetFolder = assetParent(folderPath);
      }
      await reloadAssetLibrary();
      if (usage.usedBy.some((item) => item.id === id)) reloadPreview();
      showToast(`DELETED: ${folderPath}/`);
    } catch (error) {
      showToast(errorText(error, 'DELETE_ERR'));
    }
  }

  async function handleUploadedFiles(files: File[], targetFolder = assetFolder): Promise<void> {
    for (const file of files) {
      try {
        if (file.name.toLowerCase().endsWith('.js')) {
          const base = sanitizeCodeFileName(file.name);
          const name = uniqueCodeName(base, meta.files);
          const text = await file.text();
          const res = await api.createFile(id, { name, content: text });
          addLoadedFile(res.name, res.content, res.meta.files);
          switchFile(res.name);
          showToast(`TAB_ADD: ${res.name}`);
        } else {
          const asset = await api.uploadAsset(targetFolder, file);
          await reloadAssetLibrary();
          showToast(`UPLOAD: ${asset.path}`);
        }
      } catch (error) {
        showToast(errorText(error, 'UPLOAD_ERR'));
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * Commands / quick pick / VS Code-like shortcuts
   * ------------------------------------------------------------------ */
  function cycleTab(delta: number): void {
    if (meta.files.length < 2) return;
    const index = meta.files.indexOf(activeFile);
    if (index < 0) return;
    const next = meta.files[(index + delta + meta.files.length) % meta.files.length];
    switchFile(next);
  }

  async function openQuickOpen(): Promise<void> {
    const items: QuickPickItem[] = meta.files.map((name, index) => ({
      id: name,
      label: name,
      detail: name === activeFile ? 'active tab' : 'code tab',
      hint: String(index + 1).padStart(2, '0'),
    }));
    const chosen = await quickPick.choose({
      title: 'Go to file',
      placeholder: 'Go to code tab…',
      items,
      emptyText: 'NO CODE TABS',
    });
    if (!view.dom.isConnected) return;
    if (chosen) switchFile(chosen.id);
    view.focus();
  }

  async function openCommandPalette(): Promise<void> {
    const items: QuickPickItem[] = [
      { id: 'save', label: 'File: Save all files + metadata', hint: shortcutText(['Mod', 'S']) },
      { id: 'run', label: 'Run: Save & run preview', hint: shortcutText(['Mod', 'Enter']) },
      { id: 'capture-thumb', label: 'Thumbnail: Capture current preview frame', hint: shortcutText(['Mod', 'Alt', 'T']) },
      { id: 'new-file', label: 'File: New code tab' },
      { id: 'rename-file', label: 'File: Rename active tab', hint: 'F2' },
      { id: 'delete-file', label: 'File: Delete active tab' },
      { id: 'lib-from-active', label: 'Library: Add active tab from sketch', detail: `${id}/${activeFile}` },
      { id: 'format-document', label: 'Edit: Format document', hint: shortcutText(['Shift', 'Alt', 'F']) },
      { id: 'panel-meta', label: 'Panel: Open META', hint: shortcutText(['Mod', 'Shift', 'M']) },
      { id: 'panel-lib', label: 'Panel: Open LIBRARY', hint: shortcutText(['Mod', 'Shift', 'L']) },
      { id: 'panel-files', label: 'Panel: Open FILES', hint: shortcutText(['Mod', 'Shift', 'E']) },
      { id: 'settings', label: 'Panel: Open SETTINGS + shortcuts', hint: shortcutText(['Mod', ',']) },
      { id: 'mode-code', label: 'View: CODE', hint: shortcutText(['Alt', '1']) },
      { id: 'mode-split', label: 'View: SPLIT', hint: shortcutText(['Alt', '2']) },
      { id: 'mode-full', label: 'View: FULL preview', hint: shortcutText(['Alt', '3']) },
      { id: 'close-panel', label: 'Panel: Close open panel', hint: 'Esc' },
      { id: 'gallery', label: 'Go: Back to gallery' },
    ];
    const chosen = await quickPick.choose({
      title: 'Command palette',
      placeholder: 'Type a command…',
      items,
      emptyText: 'NO COMMANDS',
    });
    if (!view.dom.isConnected) return;
    if (!chosen) {
      view.focus();
      return;
    }
    await runCommand(chosen.id);
    if (view.dom.isConnected && !drawer.current && document.activeElement === document.body) view.focus();
  }

  async function runCommand(commandId: string): Promise<void> {
    switch (commandId) {
      case 'save':
        await manualSave();
        break;
      case 'run':
        await runPreview();
        break;
      case 'capture-thumb':
        await captureThumbnail();
        break;
      case 'new-file':
        await addFile();
        break;
      case 'rename-file':
        startRename(activeFile);
        break;
      case 'delete-file':
        await deleteFile(activeFile);
        break;
      case 'lib-from-active':
        await registerLibraryFromSketch(id, activeFile);
        break;
      case 'format-document':
        await formatActiveFile();
        break;
      case 'panel-meta':
        openPanel('meta');
        break;
      case 'panel-lib':
        openPanel('lib');
        break;
      case 'panel-files':
        openPanel('files');
        break;
      case 'settings':
        openPanel('set');
        break;
      case 'mode-code':
        setMode('code');
        break;
      case 'mode-split':
        setMode('split');
        break;
      case 'mode-full':
        setMode('full');
        break;
      case 'close-panel':
        drawer.close();
        break;
      case 'gallery':
        location.hash = '#/';
        break;
      default:
        break;
    }
  }

  /* ------------------------------------------------------------------ *
   * Global shortcuts / unload guards
   * ------------------------------------------------------------------ */
  function onGlobalKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented || quickPick.isOpen) return;
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    const code = event.code;
    const target = event.target;
    const inField =
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
    const inEditor =
      target instanceof HTMLElement && (Boolean(target.closest('.editor-host')) || target.isContentEditable);
    const altAllowed = !inField || inEditor;

    if (mod && event.altKey && !event.shiftKey && code === 'KeyT') {
      event.preventDefault();
      void captureThumbnail();
      return;
    }

    if (mod && !event.altKey) {
      if (code === 'KeyF' && !event.shiftKey && searchPanelOpen(view.state)) {
        // The search input lives outside CodeMirror's keymap scope. Close the
        // panel from here so Cmd/Ctrl+F toggles even while typing in it.
        event.preventDefault();
        toggleSearchPanel(view);
        view.focus();
        return;
      }
      if (key === 's' && !event.shiftKey) {
        event.preventDefault();
        void manualSave();
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        void runPreview();
        return;
      }
      if (code === 'KeyP' && event.shiftKey) {
        event.preventDefault();
        void openCommandPalette();
        return;
      }
      if (code === 'KeyP' && !event.shiftKey) {
        event.preventDefault();
        void openQuickOpen();
        return;
      }
      if (code === 'Comma' && !event.shiftKey) {
        event.preventDefault();
        openPanel('set');
        return;
      }
      if (code === 'KeyB' && !event.shiftKey) {
        event.preventDefault();
        toggleLastPanel();
        return;
      }
      if (event.shiftKey && code === 'KeyM') {
        event.preventDefault();
        openPanel('meta');
        return;
      }
      if (event.shiftKey && code === 'KeyL') {
        event.preventDefault();
        openPanel('lib');
        return;
      }
      if (event.shiftKey && code === 'KeyE') {
        event.preventDefault();
        openPanel('files');
        return;
      }
      return;
    }

    if (event.key === 'F1') {
      event.preventDefault();
      void openCommandPalette();
      return;
    }
    if (event.key === 'F2') {
      if (inField) return;
      event.preventDefault();
      if (renamingName === null) startRename(activeFile);
      return;
    }

    if (event.shiftKey && event.altKey && !mod && code === 'KeyF') {
      event.preventDefault();
      void formatActiveFile();
      return;
    }

    if (event.altKey && !mod && !event.shiftKey && altAllowed) {
      if (code === 'BracketLeft') {
        event.preventDefault();
        cycleTab(-1);
      } else if (code === 'BracketRight') {
        event.preventDefault();
        cycleTab(1);
      } else if (code === 'Digit1') {
        event.preventDefault();
        setMode('code');
      } else if (code === 'Digit2') {
        event.preventDefault();
        setMode('split');
      } else if (code === 'Digit3') {
        event.preventDefault();
        setMode('full');
      }
    }
  }

  function onBeforeUnload(event: BeforeUnloadEvent): void {
    if (deleted) return;
    if (filesDirty() || metaDirty() || statusSaving) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  function onWindowDragOver(event: DragEvent): void {
    if (event.dataTransfer && Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault();
  }

  function onWindowDrop(event: DragEvent): void {
    if (event.dataTransfer && Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault();
  }

  window.addEventListener('keydown', onGlobalKeyDown);
  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener('dragover', onWindowDragOver);
  window.addEventListener('drop', onWindowDrop);

  /* ------------------------------------------------------------------ *
   * Init
   * ------------------------------------------------------------------ */
  view = new EditorView({ state: getState(activeFile), parent: editorHost });
  renderTabs();
  updateStatus();
  // Jost Variable can finish loading after first paint; re-measure once ready.
  void document.fonts?.ready.then(() => fitTitleWidth());

  return {
    el: rootEl,
    async canLeave(): Promise<boolean> {
      if (deleted) return true;
      if (filesDirty() || metaDirty()) {
        const ok = await saveAll();
        if (!ok) {
          return showConfirmModal({
            title: 'UNSAVED CHANGES',
            message: 'Some changes could not be saved. Leave anyway?',
            confirmLabel: 'LEAVE',
          });
        }
      }
      return true;
    },
    destroy(): void {
      layoutResizers.destroy();
      closeAssetMenu();
      quickPick.close();
      window.removeEventListener('keydown', onGlobalKeyDown);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('dragover', onWindowDragOver);
      window.removeEventListener('drop', onWindowDrop);
      window.removeEventListener('message', onFrameMessage);
      drawer.destroy();
      view.destroy();
      previewFrame.src = 'about:blank';
    },
  };
}
