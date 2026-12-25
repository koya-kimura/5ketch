import { icon } from './icons';
import { el, showToast } from './util';

/** Every editable color token. Values are written to :root as CSS variables. */
export const THEME_TOKENS: ReadonlyArray<readonly [name: string, defaultValue: string]> = [
  ['--bg', '#ffffff'],
  ['--surface', '#f7f7f5'],
  ['--border', '#d7d7d2'],
  ['--text', '#111111'],
  ['--muted', '#6f6f6a'],
  ['--accent', '#15803d'],
  ['--accent-text', '#ffffff'],
  ['--syn-kw', '#b4237c'],
  ['--syn-fn', '#1d5fd0'],
  ['--syn-str', '#1a7f37'],
  ['--syn-num', '#b45309'],
  ['--syn-com', '#87877f'],
];

const STORAGE_KEY = '5ketch.theme.v2';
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
      icon('reset', 14),
      el('span', {}, 'RESET'),
    ),
  );
  return panel;
}
