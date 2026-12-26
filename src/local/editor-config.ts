import { HighlightStyle } from '@codemirror/language';
import { closeSearchPanel, openSearchPanel, searchPanelOpen } from '@codemirror/search';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

/** Typing `}` on a blank indented line consumes a closing brace already on the next line. */
export const smartBraceInputHandler = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== '}' || from !== to) return false;
  const { state } = view;
  if (state.selection.ranges.length !== 1) return false;
  const line = state.doc.lineAt(from);
  if (/\S/.test(state.sliceDoc(line.from, from)) || /\S/.test(state.sliceDoc(from, line.to))) return false;
  if (line.number >= state.doc.lines) return false;
  const next = state.doc.line(line.number + 1);
  const nextIndent = /^\s*/.exec(next.text)?.[0] ?? '';
  if (next.text.charAt(nextIndent.length) !== '}') return false;
  const removeEnd = next.from + nextIndent.length + 1;
  view.dispatch({
    changes: { from: line.from, to: removeEnd, insert: `${nextIndent}}` },
    selection: { anchor: line.from + nextIndent.length + 1 },
    scrollIntoView: true,
    userEvent: 'input.type',
  });
  return true;
});

/** Cmd/Ctrl+F opens the search panel when closed, closes it when already open. */
export function toggleSearchPanel(target: EditorView): boolean {
  if (searchPanelOpen(target.state)) return closeSearchPanel(target);
  return openSearchPanel(target);
}

export const editorTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      color: 'var(--text)',
      backgroundColor: 'transparent',
      fontSize: '14.52px',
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
      backgroundColor: 'color-mix(in srgb, var(--text) 5%, transparent)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'color-mix(in srgb, var(--text) 8%, transparent)',
      color: 'var(--text)',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'color-mix(in srgb, var(--text) 18%, transparent)',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--text)',
    },
    '.cm-matchingBracket': {
      backgroundColor: 'color-mix(in srgb, var(--text) 10%, transparent)',
    },
    '.cm-foldPlaceholder': {
      backgroundColor: 'var(--surface)',
      border: 'none',
      color: 'var(--muted)',
      padding: '0 6px',
    },
    '.cm-panel.cm-search': {
      padding: '6px 8px',
      backgroundColor: 'var(--bg)',
      color: 'var(--text)',
      fontFamily: 'inherit',
      fontSize: '11px',
    },
    '.cm-panel.cm-search input, .cm-panel.cm-search button': {
      fontFamily: 'inherit',
    },
    '.cm-textfield': {
      padding: '3px 6px',
      border: 'none',
      borderRadius: '0',
      backgroundColor: 'var(--surface)',
      color: 'var(--text)',
      fontSize: '11px',
    },
    '.cm-button': {
      padding: '2px 8px',
      border: '1px solid var(--border)',
      borderRadius: '0',
      backgroundImage: 'none',
      backgroundColor: 'var(--bg)',
      color: 'var(--text)',
      fontSize: '10px',
      cursor: 'pointer',
    },
    '.cm-button:hover': {
      backgroundColor: 'var(--surface)',
    },
    '.cm-panel.cm-search label': {
      color: 'var(--muted)',
      fontSize: '10px',
    },
    '.cm-searchMatch': {
      backgroundColor: 'color-mix(in srgb, var(--signal) 45%, transparent)',
      outline: '1px solid var(--border)',
    },
    '.cm-searchMatch.cmSearchMatch-selected': {
      backgroundColor: 'var(--signal)',
    },
  },
  { dark: false },
);

export const jsHighlight = HighlightStyle.define([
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
