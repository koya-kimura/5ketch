import { el, showToast } from './util';

/** Every editable color token. Values are written to :root as CSS variables. */
export const THEME_TOKENS: ReadonlyArray<readonly [name: string, defaultValue: string]> = [
  ['--bg', '#0d0d0d'],
  ['--surface', '#141414'],
  ['--border', '#2e2e2e'],
  ['--text', '#e6e6e6'],
  ['--muted', '#777777'],
  ['--accent', '#58c4ff'],
  ['--accent-text', '#000000'],
  ['--syn-kw', '#ff79c6'],
  ['--syn-fn', '#58c4ff'],
  ['--syn-str', '#a6e22e'],
  ['--syn-num', '#ffb86c'],
  ['--syn-com', '#666666'],
];

const STORAGE_KEY = '5ketch.theme.v1';
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

type Theme = Record<string, string>;

function defaults(): Theme {
  return Object.fromEntries(THEME_TOKENS.map(([name, value]) => [name, value]));
}

function loadTheme(): Theme {
  const theme = defaults();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return theme;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return theme;
    for (const [name] of THEME_TOKENS) {
      const value = (parsed as Record<string, unknown>)[name];
      if (typeof value === 'string' && HEX_RE.test(value)) theme[name] = value;
    }
  } catch {
    // ignore corrupt / unavailable storage
  }
  return theme;
}

let current: Theme | null = null;

function ensure(): Theme {
  if (!current) current = loadTheme();
  return current;
}

function apply(theme: Theme): void {
  const root = document.documentElement;
  for (const [name] of THEME_TOKENS) root.style.setProperty(name, theme[name]);
}

function persist(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(theme));
  } catch {
    // storage may be unavailable (private mode); colors still apply for this session
  }
}

export function initTheme(): void {
  current = loadTheme();
  apply(current);
}

/** SET drawer content: one color picker per token + RESET. */
export function buildThemePanel(): HTMLElement {
  const theme = ensure();
  const panel = el('div', { class: 'drawer-panel' });

  for (const [name] of THEME_TOKENS) {
    const hex = el('span', { class: 'color-hex' }, theme[name].toUpperCase());
    const picker = el('input', {
      class: 'color-picker',
      type: 'color',
      value: theme[name],
      'aria-label': `${name} color`,
      title: name,
    });
    picker.addEventListener('input', () => {
      theme[name] = picker.value;
      hex.textContent = picker.value.toUpperCase();
      apply(theme);
      persist(theme);
    });
    panel.append(
      el(
        'div',
        { class: 'color-row' },
        el('span', { class: 'color-label' }, name),
        el('span', { class: 'color-control' }, hex, picker),
      ),
    );
  }

  panel.append(
    el(
      'button',
      {
        class: 'reset-btn',
        type: 'button',
        onclick: () => {
          current = defaults();
          apply(current);
          persist(current);
          panel.replaceWith(buildThemePanel());
          showToast('RESET_OK');
        },
      },
      'RESET',
    ),
  );
  return panel;
}
