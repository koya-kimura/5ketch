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
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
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
import { tags as t } from '@lezer/highlight';
import { LICENSES } from '../../shared/licenses.mjs';
import { isCodeFileName, sanitizeCodeFileName } from '../../shared/validate.mjs';
import { Drawer } from '../app/drawer';
import { icon, type IconName } from '../app/icons';
import { buildThemePanel } from '../app/theme';
import type { AssetInfo, LibraryEntry, LocalPanel, SketchMeta, View } from '../app/types';
import {
  copyToClipboard,
  createSketchFrame,
  el,
  hudLibName,
  licenseInfo,
  previewUrl,
  showToast,
} from '../app/util';
import '../styles/studio.css';
import { api, errorText } from './api';
import { QuickPick, type QuickPickItem } from './quick-pick';
import { SHORTCUT_GROUPS, keyLabel, shortcutText } from './shortcuts';
import { captureAndSaveThumbnail } from './thumbnail';

type Mode = 'code' | 'split' | 'full';

const MODE_KEY = '5ketch.mode';

const editorTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      color: 'var(--text)',
      backgroundColor: 'transparent',
      fontSize: '12px',
    },
    '.cm-scroller': {
      fontFamily: 'inherit',
      lineHeight: '1.6',
      overflow: 'auto',
    },
    '.cm-content': {
      padding: '12px 0',
      caretColor: 'var(--text)',
    },
    '.cm-line': {
      padding: '0 12px',
    },
    '.cm-gutters': {
      backgroundColor: 'transparent',
      color: 'var(--muted)',
      border: 'none',
    },
    '.cm-lineNumbers .cm-gutterElement': {
      padding: '0 8px 0 12px',
      minWidth: '44px',
    },
    '.cm-foldGutter .cm-gutterElement': {
      padding: '0 4px',
      color: 'var(--muted)',
      cursor: 'pointer',
    },
    '.cm-activeLine': {
      backgroundColor: 'color-mix(in srgb, var(--signal) 12%, transparent)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'var(--signal)',
      color: 'var(--signal-text)',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'color-mix(in srgb, var(--signal) 40%, transparent)',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--text)',
    },
    '.cm-matchingBracket': {
      backgroundColor: 'color-mix(in srgb, var(--signal) 30%, transparent)',
      outline: '1px solid var(--text)',
    },
    '.cm-foldPlaceholder': {
      backgroundColor: 'var(--bg)',
      border: '1px solid var(--text)',
      color: 'var(--text)',
      padding: '0 6px',
    },
  },
  { dark: false },
);

const jsHighlight = HighlightStyle.define([
  {
    tag: [
      t.keyword,
      t.controlKeyword,
      t.operatorKeyword,
      t.definitionKeyword,
      t.moduleKeyword,
      t.self,
      t.null,
      t.bool,
    ],
    color: 'var(--syn-kw)',
  },
  { tag: [t.string, t.special(t.string), t.regexp, t.character], color: 'var(--syn-str)' },
  { tag: [t.number, t.integer, t.float], color: 'var(--syn-num)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--syn-com)', fontStyle: 'italic' },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))],
    color: 'var(--syn-fn)',
  },
  { tag: [t.className, t.typeName, t.namespace], color: 'var(--syn-fn)' },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: 'var(--muted)' },
  { tag: [t.meta, t.processingInstruction], color: 'var(--muted)' },
  { tag: [t.definition(t.variableName), t.variableName, t.propertyName, t.attributeName], color: 'var(--text)' },
]);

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
  const [detail, registryResponse] = await Promise.all([api.getSketch(sketchId), api.listLibs()]);
  const id = detail.meta.id;

  let meta: SketchMeta = cloneMeta(detail.meta);
  let savedMeta: SketchMeta = cloneMeta(detail.meta);
  let registry: LibraryEntry[] = registryResponse.libraries.slice();
  let assets: AssetInfo[] = detail.assets.slice();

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
  let statusSaving = false;
  let saveChain: Promise<boolean> = Promise.resolve(true);
  let metaSaveChain: Promise<boolean> = Promise.resolve(true);
  const states = new Map<string, EditorState>();
  let view!: EditorView;

  /* ------------------------------------------------------------------ *
   * DOM skeleton
   * ------------------------------------------------------------------ */
  const drawer = new Drawer();

  const titleInput = el('input', {
    class: 'title-input',
    type: 'text',
    spellcheck: 'false',
    maxlength: '80',
    'aria-label': 'Sketch title',
    title: 'Title — saved on blur or Cmd/Ctrl+S',
  });
  titleInput.value = meta.title;

  const licenseBadge = el('button', {
    class: 'license-badge',
    type: 'button',
    title: 'Click to cycle license',
  });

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
  const panelShortcuts: Record<LocalPanel, string[]> = {
    meta: ['Mod', 'Shift', 'M'],
    lib: ['Mod', 'Shift', 'L'],
    files: ['Mod', 'Shift', 'E'],
    set: ['Mod', ','],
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
        title: `${panelTitles[name]} (${shortcutText(panelShortcuts[name])})`,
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
  };

  const modeNames: Mode[] = ['code', 'split', 'full'];
  const modeIcons: Record<Mode, IconName> = { code: 'code', split: 'split', full: 'full' };
  const modeKeys: Record<Mode, string> = { code: '1', split: '2', full: '3' };
  const modeButtons = {} as Record<Mode, HTMLButtonElement>;
  for (const name of modeNames) {
    const btn = el(
      'button',
      {
        class: `h-btn icon-btn${name === mode ? ' active' : ''}`,
        type: 'button',
        'data-mode': name,
        title: `${name.toUpperCase()} view (${shortcutText(['Alt', modeKeys[name]])})`,
        'aria-label': `${name.toUpperCase()} view`,
      },
      icon(modeIcons[name], 18),
    );
    btn.addEventListener('click', () => setMode(name));
    modeButtons[name] = btn;
  }

  const tabbar = el('div', { class: 'tabbar', role: 'tablist', 'aria-label': 'Files' });
  const editorHost = el('div', { class: 'editor-host' });
  const statusFile = el('span', { class: 'status-file' });
  const statusState = el('button', {
    class: 'status-state',
    type: 'button',
    title: `Save all (${shortcutText(['Mod', 'S'])})`,
  });
  const statusPos = el('span', { class: 'status-pos' }, 'LN 1 / COL 1');
  const statusBar = el('div', { class: 'editor-status' }, statusFile, statusState, statusPos);
  const editorPane = el('div', { class: 'editor-pane' }, tabbar, editorHost, statusBar);

  const previewFrame = createSketchFrame(`${meta.title} preview`);
  previewFrame.classList.add('preview-frame');
  previewFrame.src = devPreviewUrl();
  const hud = el('div', { class: 'preview-hud' });
  const previewPane = el('div', { class: 'preview-pane' }, previewFrame, hud);

  let thumbnailBusy = false;
  const captureBtn = el(
    'button',
    {
      class: 'h-btn icon-btn',
      type: 'button',
      title: `Capture thumbnail (${shortcutText(['Mod', 'Alt', 'T'])})`,
      'aria-label': 'Capture thumbnail',
    },
    icon('capture', 18),
  );
  async function captureThumbnail(): Promise<void> {
    if (thumbnailBusy) return;
    thumbnailBusy = true;
    captureBtn.disabled = true;
    try {
      await captureAndSaveThumbnail(id, previewFrame);
      showToast('THUMB_SAVED');
    } catch (error) {
      const code = error instanceof Error ? error.message : 'FAILED';
      showToast(`THUMB_ERR: ${code}`);
    } finally {
      thumbnailBusy = false;
      captureBtn.disabled = false;
    }
  }
  captureBtn.addEventListener('click', () => void captureThumbnail());
  const onFrameMessage = (event: MessageEvent): void => {
    if (event.source !== previewFrame.contentWindow) return;
    const data = event.data as { type?: unknown } | null;
    if (data && data.type === '5ketch:capture-shortcut') void captureThumbnail();
  };
  window.addEventListener('message', onFrameMessage);
  const studioEl = el(
    'section',
    { class: `studio-view mode-${mode}`, 'aria-label': 'Studio' },
    editorPane,
    previewPane,
  );

  const playBtn = el(
    'button',
    {
      class: 'h-btn icon-btn',
      type: 'button',
      title: `Save & Run (${shortcutText(['Mod', 'Enter'])})`,
      'aria-label': 'Save & Run',
    },
    icon('play', 18),
  );
  playBtn.addEventListener('click', () => void runPreview());
  statusState.addEventListener('click', () => void manualSave());
  licenseBadge.addEventListener('click', () => void cycleLicense());

  const header = el(
    'header',
    { class: 'header' },
    el(
      'div',
      { class: 'header-group left' },
      el(
        'a',
        { class: 'h-btn icon-btn', href: '#/', title: 'Back to gallery', 'aria-label': 'Back to gallery' },
        icon('back', 18),
      ),
      titleInput,
    ),
    el('div', { class: 'header-group center' }, playBtn, modeButtons.code, modeButtons.split, modeButtons.full),
    el(
      'div',
      { class: 'header-group right' },
      drawerButtons.meta,
      drawerButtons.lib,
      drawerButtons.files,
      drawerButtons.set,
      captureBtn,
      licenseBadge,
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

  function updateLicenseBadge(): void {
    const license = licenseInfo(meta.license);
    licenseBadge.textContent = license.short;
    licenseBadge.title = `${license.name} — click to cycle`;
  }

  function filesDirty(): boolean {
    return meta.files.some((name) => (buffers[name] ?? '') !== (saved[name] ?? ''));
  }

  function metaDirty(): boolean {
    return metaCore(meta) !== metaCore(savedMeta);
  }

  function updateStatus(): void {
    statusFile.textContent = activeFile;
    let text = 'SAVED';
    let cls = 'status-state';
    if (statusSaving) {
      text = 'SAVING';
      cls += ' saving';
    } else if (filesDirty() || metaDirty()) {
      text = 'DIRTY';
      cls += ' dirty';
    }
    statusState.textContent = text;
    statusState.className = cls;
  }

  function updateCursor(): void {
    const head = view.state.selection.main.head;
    const line = view.state.doc.lineAt(head);
    statusPos.textContent = `LN ${line.number} / COL ${head - line.from + 1}`;
  }

  function updateHud(): void {
    const enabled = registry.filter((entry) => entry.builtin || meta.libraries.includes(entry.id));
    hud.replaceChildren(
      ...enabled.map((entry) => el('span', { class: 'hud-item on', title: entry.name }, hudLibName(entry))),
    );
    hud.title = enabled.map((entry) => entry.name).join(', ');
  }

  function refreshTabDirty(): void {
    for (const tab of tabbar.querySelectorAll<HTMLElement>('.file-tab')) {
      const name = tab.dataset.name;
      if (!name) continue;
      tab.classList.toggle('dirty', (buffers[name] ?? '') !== (saved[name] ?? ''));
    }
  }

  function refreshOpenPanel(name: LocalPanel): void {
    if (drawer.current === name) drawer.setContent(buildPanel(name));
  }

  function refreshLibsUi(): void {
    refreshOpenPanel('lib');
    updateHud();
    updateStatus();
  }

  function refreshAssetsUi(): void {
    refreshOpenPanel('files');
  }

  function refreshMetaUi(): void {
    updateLicenseBadge();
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
    foldGutter(),
    drawSelection(),
    dropCursor(),
    indentOnInput(),
    bracketMatching(),
    closeBrackets(),
    EditorState.allowMultipleSelections.of(true),
    javascript(),
    syntaxHighlighting(jsHighlight),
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
    ]),
    keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        buffers[activeFile] = update.state.doc.toString();
        refreshTabDirty();
        updateStatus();
      }
      if (update.docChanged || update.selectionSet) updateCursor();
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
    updateCursor();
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
      meta.files = [...res.meta.files];
      savedMeta.files = [...res.meta.files];
      renderTabs();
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
      const isDirty = (buffers[name] ?? '') !== (saved[name] ?? '');
      const tab = el('div', {
        class: `file-tab${isActive ? ' active' : ''}${isDirty ? ' dirty' : ''}${renamingName === name ? ' renaming' : ''}`,
        'data-name': name,
        role: 'tab',
        'aria-selected': String(isActive),
        title: 'Double-click (or F2) to rename',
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
              title: `Delete ${name}`,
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
      fragment.append(tab);
    }

    fragment.append(
      el(
        'button',
        { class: 'tab-add-btn', type: 'button', title: 'New file', 'aria-label': 'New file', onclick: () => void addFile() },
        '加',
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

  async function addFile(): Promise<void> {
    try {
      const res = await api.createFile(id);
      meta.files = [...res.meta.files];
      savedMeta.files = [...res.meta.files];
      saved[res.name] = res.content;
      buffers[res.name] = res.content;
      states.delete(res.name);
      switchFile(res.name);
      showToast(`ADDED: ${res.name}`);
    } catch (error) {
      showToast(errorText(error, 'ADD_ERR'));
    }
  }

  async function deleteFile(name: string): Promise<void> {
    if (meta.files.length <= 1) {
      showToast('LAST_FILE');
      return;
    }
    const dirty = (buffers[name] ?? '') !== (saved[name] ?? '');
    if (!window.confirm(`Delete ${name}${dirty ? ' (unsaved changes)' : ''}?`)) return;
    const oldIndex = meta.files.indexOf(name);
    try {
      const res = await api.deleteFile(id, name);
      delete buffers[name];
      delete saved[name];
      states.delete(name);
      meta.files = [...res.meta.files];
      savedMeta.files = [...res.meta.files];
      if (activeFile === name) {
        const nextName = meta.files[Math.min(oldIndex, meta.files.length - 1)];
        activeFile = nextName;
        view.setState(getState(nextName));
        updateCursor();
      }
      renderTabs();
      updateStatus();
      showToast(`DELETED: ${name}`);
    } catch (error) {
      showToast(errorText(error, 'DELETE_ERR'));
    }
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
    const dirtyFiles = meta.files.filter((name) => (buffers[name] ?? '') !== (saved[name] ?? ''));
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

  async function manualSave(): Promise<void> {
    const ok = await saveAll();
    if (ok) showToast('SAVED');
  }

  function reloadPreview(): void {
    previewFrame.src = devPreviewUrl();
  }

  async function runPreview(): Promise<void> {
    const ok = await saveAll();
    if (!ok) return;
    reloadPreview();
    showToast('RUN');
  }

  /* ------------------------------------------------------------------ *
   * Mode + header title / license
   * ------------------------------------------------------------------ */
  function setMode(next: Mode): void {
    mode = next;
    studioEl.classList.remove('mode-code', 'mode-split', 'mode-full');
    studioEl.classList.add(`mode-${next}`);
    for (const name of modeNames) modeButtons[name].classList.toggle('active', name === next);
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
    void saveMetaNow();
  });
  titleInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      titleInput.blur();
    }
  });

  async function cycleLicense(): Promise<void> {
    const index = LICENSES.findIndex((license) => license.id === meta.license);
    const next = LICENSES[(index + 1) % LICENSES.length];
    meta.license = next.id;
    updateLicenseBadge();
    updateStatus();
    const ok = await saveMetaNow();
    if (ok) showToast(`LICENSE: ${next.short}`);
  }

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
    return el('div', { class: 'drawer-panel settings-panel' }, buildThemePanel(), buildShortcutsPanel());
  }

  function toggleRow(
    label: string,
    get: () => boolean,
    set: (value: boolean) => void,
    toastPrefix: string,
  ): HTMLElement {
    const initial = get();
    const nameEl = el('span', { class: `lib-row-name ${initial ? 'on' : 'off'}` }, label);
    const toggle = el('button', {
      class: `toggle-btn${initial ? ' on' : ''}`,
      type: 'button',
      role: 'switch',
      'aria-checked': String(initial),
      'aria-label': label,
      title: label,
    });
    toggle.addEventListener('click', () => {
      const next = !get();
      set(next);
      toggle.classList.toggle('on', next);
      toggle.setAttribute('aria-checked', String(next));
      nameEl.className = `lib-row-name ${next ? 'on' : 'off'}`;
      updateStatus();
      void saveMetaNow().then((ok) => {
        if (ok) showToast(`${toastPrefix}: ${next ? 'ON' : 'OFF'}`);
      });
    });
    return el('div', { class: 'lib-row' }, nameEl, toggle);
  }

  function buildMetaPanel(): HTMLElement {
    const panel = el('div', { class: 'drawer-panel' });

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
      void saveMetaNow();
    });
    titleField.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        titleField.blur();
      }
    });
    panel.append(el('label', { class: 'meta-field' }, el('span', { class: 'meta-label' }, 'TITLE'), titleField));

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
    panel.append(el('label', { class: 'meta-field' }, el('span', { class: 'meta-label' }, 'CREATED'), dateField));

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
    panel.append(
      el('label', { class: 'meta-field' }, el('span', { class: 'meta-label' }, 'TAGS (CSV)'), tagsField),
    );

    const licenseSelect = el('select', { class: 'meta-select', 'aria-label': 'License' });
    for (const license of LICENSES) {
      const option = el('option', { value: license.id, title: license.name }, license.short);
      if (license.id === meta.license) option.selected = true;
      licenseSelect.append(option);
    }
    licenseSelect.addEventListener('change', () => {
      meta.license = licenseSelect.value;
      updateLicenseBadge();
      updateStatus();
      void saveMetaNow().then((ok) => {
        if (ok) showToast(`LICENSE: ${licenseInfo(meta.license).short}`);
      });
    });
    panel.append(
      el('label', { class: 'meta-field' }, el('span', { class: 'meta-label' }, 'LICENSE'), licenseSelect),
    );

    panel.append(
      toggleRow(
        'PUBLIC',
        () => meta.public,
        (value) => {
          meta.public = value;
        },
        'PUBLIC',
      ),
    );
    panel.append(
      toggleRow(
        'CODE VIEW',
        () => meta.showCode,
        (value) => {
          meta.showCode = value;
        },
        'CODE',
      ),
    );

    const idRow = el(
      'div',
      { class: 'meta-id', title: 'Click to copy id' },
      icon('copy', 13),
      el('span', {}, `ID  ${meta.id}`),
    );
    idRow.addEventListener('click', () => {
      void copyToClipboard(meta.id).then((ok) => showToast(ok ? `COPIED: ${meta.id}` : 'COPY_ERR'));
    });
    panel.append(idRow);

    panel.append(
      el(
        'button',
        {
          class: 'danger-btn',
          type: 'button',
          onclick: () => void handleDeleteSketch(),
        },
        icon('trash', 15),
        el('span', {}, 'DELETE SKETCH'),
      ),
    );

    return panel;
  }

  async function handleDeleteSketch(): Promise<void> {
    if (!window.confirm(`Delete sketch "${meta.title}" (${id})? This cannot be undone.`)) return;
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

  function buildLibsPanel(): HTMLElement {
    const panel = el('div', { class: 'drawer-panel' });

    const urlInput = el('input', {
      class: 'drawer-input',
      type: 'text',
      spellcheck: 'false',
      placeholder: 'https://…/lib.js',
      'aria-label': 'Library URL',
    });
    const form = el(
      'form',
      { class: 'drawer-form' },
      urlInput,
      el(
        'button',
        { class: 'drawer-action-btn', type: 'submit', title: 'Add remote library', 'aria-label': 'Add remote library' },
        icon('plus', 16),
      ),
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = urlInput.value.trim();
      if (!value) return;
      void (async () => {
        try {
          const res = await api.addRemoteLibrary(value);
          registry = res.registry.libraries;
          refreshLibsUi();
          showToast(`LIB_ADD: ${res.entry.name}`);
        } catch (error) {
          showToast(errorText(error, 'LIB_ERR'));
        }
      })();
    });

    const fileInput = el('input', {
      type: 'file',
      accept: '.js,text/javascript',
      class: 'hidden',
      'aria-label': 'Upload library JS',
    });
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (file) void uploadLibraryFile(file);
    });

    panel.append(form);
    panel.append(
      el(
        'label',
        { class: 'drawer-action-btn full', title: 'Register a local .js file as a library' },
        icon('upload', 15),
        el('span', {}, '+ .JS'),
        fileInput,
      ),
    );

    // Add a library directly from a saved sketch code file.
    panel.append(el('div', { class: 'drawer-section-label' }, 'FROM SKETCH'));
    const picker = el('select', {
      class: 'drawer-input drawer-select',
      'aria-label': 'Sketch file to register as a library',
    });
    picker.disabled = true;
    picker.append(el('option', { value: '' }, 'SELECT SKETCH FILE…'));
    const addFromSketchBtn = el(
      'button',
      {
        class: 'drawer-action-btn',
        type: 'submit',
        title: 'Add selected sketch file as a library',
        'aria-label': 'Add selected sketch file as a library',
        disabled: true,
      },
      icon('plus', 16),
    );
    const sketchForm = el('form', { class: 'drawer-form' }, picker, addFromSketchBtn);
    sketchForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = picker.value;
      if (!value) return;
      const slash = value.lastIndexOf('/');
      if (slash <= 0) return;
      void registerLibraryFromSketch(value.slice(0, slash), value.slice(slash + 1));
    });
    picker.addEventListener('change', () => {
      addFromSketchBtn.disabled = !picker.value;
    });
    panel.append(sketchForm);
    void api
      .listSketchFiles()
      .then((res) => {
        if (!picker.isConnected) return;
        for (const group of res.sketches) {
          for (const file of group.files) {
            const suffix = group.id === id ? ' · THIS' : '';
            picker.append(
              el('option', { value: `${group.id}/${file}` }, `${group.title} / ${file}${suffix}`),
            );
          }
        }
        picker.disabled = false;
      })
      .catch((error) => {
        showToast(errorText(error, 'FILES_ERR'));
      });

    for (const entry of registry) {
      const enabled = entry.builtin || meta.libraries.includes(entry.id);
      const row = el(
        'div',
        { class: 'lib-row' },
        el(
          'span',
          { class: `lib-row-name ${enabled ? 'on' : 'off'}`, title: entry.url ? `${entry.name} — ${entry.url}` : entry.name },
          entry.name,
        ),
      );
      if (entry.builtin) {
        row.append(el('span', { class: 'lib-tag', title: 'Always loaded first' }, 'CORE'));
      } else {
        row.append(
          el(
            'button',
            {
              class: 'lib-row-btn',
              type: 'button',
              title: `Remove ${entry.name}`,
              'aria-label': `Remove ${entry.name}`,
              onclick: () => void handleRemoveLibrary(entry),
            },
            icon('close', 15),
          ),
        );
        const toggle = el('button', {
          class: `toggle-btn${enabled ? ' on' : ''}`,
          type: 'button',
          role: 'switch',
          'aria-checked': String(enabled),
          'aria-label': `Toggle ${entry.name}`,
          title: `Toggle ${entry.name}`,
        });
        toggle.addEventListener('click', () => void toggleLibrary(entry.id));
        row.append(toggle);
      }
      panel.append(row);
    }
    return panel;
  }

  async function registerLibraryFromSketch(sketchId: string, fileName: string): Promise<void> {
    try {
      if (sketchId === id && filesDirty()) {
        const savedOk = await saveAll();
        if (!savedOk) return;
      }
      const res = await api.addLibraryFromSketch(sketchId, fileName);
      registry = res.registry.libraries;
      const wasEnabled = res.updated && !res.entry.builtin && meta.libraries.includes(res.entry.id);
      refreshLibsUi();
      showToast(`${res.updated ? 'LIB_UPDATED' : 'LIB_ADD'}: ${res.entry.name}`);
      if (wasEnabled) reloadPreview();
    } catch (error) {
      showToast(errorText(error, 'LIB_ERR'));
    }
  }

  async function toggleLibrary(libId: string): Promise<void> {
    const entry = registry.find((item) => item.id === libId);
    if (!entry || entry.builtin) return;
    const wasEnabled = meta.libraries.includes(libId);
    meta.libraries = wasEnabled
      ? meta.libraries.filter((value) => value !== libId)
      : [...meta.libraries, libId];
    refreshLibsUi();
    const ok = await saveMetaNow();
    const currentlyEnabled = meta.libraries.includes(libId);
    if (!ok) {
      if (currentlyEnabled === !wasEnabled) {
        meta.libraries = wasEnabled
          ? [...meta.libraries, libId]
          : meta.libraries.filter((value) => value !== libId);
      }
      refreshLibsUi();
      return;
    }
    refreshLibsUi();
    showToast(`LIB: ${entry.name} ${currentlyEnabled ? 'ON' : 'OFF'}`);
    reloadPreview();
  }

  async function uploadLibraryFile(file: File): Promise<void> {
    try {
      const res = await api.uploadLibrary(file);
      registry = res.registry.libraries;
      const wasEnabled = res.updated && !res.entry.builtin && meta.libraries.includes(res.entry.id);
      refreshLibsUi();
      showToast(`${res.updated ? 'LIB_UPDATED' : 'LIB_ADD'}: ${res.entry.name}`);
      if (wasEnabled) reloadPreview();
    } catch (error) {
      showToast(errorText(error, 'LIB_ERR'));
    }
  }

  async function handleRemoveLibrary(entry: LibraryEntry): Promise<void> {
    if (entry.builtin) return;
    const detailText = entry.src ? ' Its file in libs/ is deleted too.' : '';
    if (!window.confirm(`Remove library "${entry.name}"?${detailText}`)) return;
    try {
      const res = await api.deleteLibrary(entry.id);
      registry = res.registry.libraries;
      const wasEnabled = meta.libraries.includes(entry.id);
      if (wasEnabled) meta.libraries = meta.libraries.filter((value) => value !== entry.id);
      savedMeta.libraries = savedMeta.libraries.filter((value) => value !== entry.id);
      refreshLibsUi();
      if (wasEnabled) reloadPreview();
      showToast(`LIB_DEL: ${entry.name}`);
    } catch (error) {
      showToast(errorText(error, 'LIB_ERR'));
    }
  }

  function buildAssetsPanel(): HTMLElement {
    const panel = el('div', { class: 'drawer-panel' });

    const fileInput = el('input', {
      type: 'file',
      multiple: true,
      class: 'hidden',
      'aria-label': 'Upload files',
    });
    fileInput.addEventListener('change', () => {
      const files = fileInput.files ? Array.from(fileInput.files) : [];
      fileInput.value = '';
      if (files.length) void handleUploadedFiles(files);
    });

    const dropzone = el(
      'label',
      { class: 'dropzone', title: 'Upload assets or .js tabs' },
      icon('upload', 18),
      el('span', {}, 'DROP / SELECT'),
      fileInput,
    );
    dropzone.addEventListener('dragover', (event) => {
      event.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', (event) => {
      event.preventDefault();
      dropzone.classList.remove('dragover');
      const files = event.dataTransfer ? Array.from(event.dataTransfer.files) : [];
      if (files.length) void handleUploadedFiles(files);
    });
    panel.append(dropzone);

    if (assets.length === 0) panel.append(el('div', { class: 'empty-row' }, 'NO ASSETS'));

    for (const asset of assets) {
      panel.append(
        el(
          'div',
          { class: 'asset-row' },
          el('span', { class: 'asset-name', title: asset.path }, asset.name),
          el(
            'button',
            {
              class: 'asset-copy',
              type: 'button',
              title: `Copy path ${asset.path}`,
              'aria-label': `Copy path ${asset.path}`,
              onclick: () => {
                void copyToClipboard(asset.path).then((ok) => showToast(ok ? `COPIED: ${asset.path}` : 'COPY_ERR'));
              },
            },
            icon('copy', 15),
          ),
          el(
            'button',
            {
              class: 'asset-del',
              type: 'button',
              title: `Delete ${asset.name}`,
              'aria-label': `Delete ${asset.name}`,
              onclick: () => void handleDeleteAsset(asset),
            },
            icon('close', 15),
          ),
        ),
      );
    }
    return panel;
  }

  async function handleDeleteAsset(asset: AssetInfo): Promise<void> {
    if (!window.confirm(`Delete asset "${asset.name}"?`)) return;
    try {
      await api.deleteAsset(id, asset.name);
      assets = assets.filter((item) => item.name !== asset.name);
      refreshAssetsUi();
      showToast(`DELETED: ${asset.name}`);
    } catch (error) {
      showToast(errorText(error, 'DELETE_ERR'));
    }
  }

  async function handleUploadedFiles(files: File[]): Promise<void> {
    for (const file of files) {
      try {
        if (file.name.toLowerCase().endsWith('.js')) {
          const base = sanitizeCodeFileName(file.name);
          const name = uniqueCodeName(base, meta.files);
          const text = await file.text();
          const res = await api.createFile(id, { name, content: text });
          saved[res.name] = res.content;
          buffers[res.name] = res.content;
          states.delete(res.name);
          meta.files = [...res.meta.files];
          savedMeta.files = [...res.meta.files];
          switchFile(res.name);
          showToast(`TAB_ADD: ${res.name}`);
        } else {
          const asset = await api.uploadAsset(id, file);
          if (!assets.some((item) => item.name === asset.name)) {
            assets = [...assets, asset].sort((a, b) => a.name.localeCompare(b.name));
          }
          refreshAssetsUi();
          showToast(`UPLOAD: ${asset.name}`);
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
  updateCursor();
  updateLicenseBadge();
  updateHud();
  updateStatus();

  return {
    el: rootEl,
    async canLeave(): Promise<boolean> {
      if (deleted) return true;
      if (filesDirty() || metaDirty()) {
        const ok = await saveAll();
        if (!ok) return window.confirm('Some changes could not be saved. Leave anyway?');
      }
      return true;
    },
    destroy(): void {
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
