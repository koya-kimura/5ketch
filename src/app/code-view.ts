import { el } from './util';

const TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(function|const|let|var|class|extends|new|return|if|else|for|while|do|switch|case|break|continue|default|try|catch|finally|throw|typeof|instanceof|in|of|this|super|import|export|from|as|async|await|yield|delete|void|static|get|set|true|false|null|undefined)\b|\b(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b|([A-Za-z_$][\w$]*(?=\s*\())/g;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Small read-only JS highlighter (no editor dependency, safe for public builds). */
export function highlightJs(code: string): string {
  let out = '';
  let last = 0;
  TOKEN_RE.lastIndex = 0;
  for (const match of code.matchAll(TOKEN_RE)) {
    const index = match.index ?? 0;
    out += escapeHtml(code.slice(last, index));
    const [full, comment, str, keyword, num, fn] = match;
    const cls = comment ? 'tok-com' : str ? 'tok-str' : keyword ? 'tok-kw' : num ? 'tok-num' : fn ? 'tok-fn' : '';
    out += cls ? `<span class="${cls}">${escapeHtml(full)}</span>` : escapeHtml(full);
    last = index + full.length;
  }
  out += escapeHtml(code.slice(last));
  return out;
}

/** Builds a static, non-editable code view with line numbers. */
export function buildReadOnlyCode(code: string): HTMLElement {
  const normalized = code.replace(/\r\n?/g, '\n');
  const display = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
  const lineCount = display.split('\n').length;
  const gutter = Array.from({ length: lineCount }, (_, i) => i + 1).join('\n');
  return el(
    'div',
    { class: 'ro-code' },
    el('pre', { class: 'ro-gutter', 'aria-hidden': 'true' }, gutter),
    el('pre', { class: 'ro-pre' }, el('code', { html: highlightJs(display) })),
  );
}
