/** Shortcut definitions shown in SETTINGS and matched by the studio. */

export const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || '');

export const MOD_LABEL = IS_MAC ? '⌘' : 'Ctrl';
export const ALT_LABEL = IS_MAC ? '⌥' : 'Alt';
export const SHIFT_LABEL = IS_MAC ? '⇧' : 'Shift';

export interface ShortcutDef {
  keys: string[];
  label: string;
}

export interface ShortcutGroup {
  title: string;
  items: ShortcutDef[];
}

export function keyLabel(token: string): string {
  switch (token) {
    case 'Mod':
      return MOD_LABEL;
    case 'Alt':
      return ALT_LABEL;
    case 'Shift':
      return SHIFT_LABEL;
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    default:
      return token;
  }
}

export function shortcutText(keys: string[]): string {
  return keys.map(keyLabel).join('+');
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'GENERAL',
    items: [
      { keys: ['Mod', 'S'], label: 'Save all files + metadata' },
      { keys: ['Mod', 'Enter'], label: 'Save & run preview' },
      { keys: ['Mod', 'Alt', 'T'], label: 'Capture current frame as thumbnail' },
      { keys: ['Mod', 'Shift', 'P'], label: 'Command palette (or F1)' },
      { keys: ['Mod', 'P'], label: 'Quick open a code tab' },
      { keys: ['Esc'], label: 'Close picker / drawer' },
    ],
  },
  {
    title: 'TABS & PANELS',
    items: [
      { keys: ['F2'], label: 'Rename active tab' },
      { keys: ['Alt', ']'], label: 'Next tab' },
      { keys: ['Alt', '['], label: 'Previous tab' },
      { keys: ['Mod', 'B'], label: 'Toggle last panel' },
      { keys: ['Mod', 'Shift', 'M'], label: 'META panel' },
      { keys: ['Mod', 'Shift', 'L'], label: 'LIB panel' },
      { keys: ['Mod', 'Shift', 'E'], label: 'FILES panel' },
      { keys: ['Mod', ','], label: 'SETTINGS panel' },
    ],
  },
  {
    title: 'VIEW',
    items: [
      { keys: ['Alt', '1'], label: 'CODE view' },
      { keys: ['Alt', '2'], label: 'SPLIT view' },
      { keys: ['Alt', '3'], label: 'FULL preview' },
    ],
  },
  {
    title: 'EDITOR',
    items: [
      { keys: ['Mod', 'F'], label: 'Toggle find / replace' },
      { keys: ['F3'], label: 'Find next' },
      { keys: ['Shift', 'F3'], label: 'Find previous' },
      { keys: ['Mod', 'G'], label: 'Go to line' },
      { keys: ['Mod', 'D'], label: 'Select next occurrence' },
      { keys: ['Mod', 'Shift', 'L'], label: 'Select all occurrences' },
      { keys: ['Shift', 'Alt', 'F'], label: 'Format document' },
      { keys: ['Mod', '/'], label: 'Toggle line comment' },
      { keys: ['Alt', 'ArrowUp'], label: 'Move line up' },
      { keys: ['Alt', 'ArrowDown'], label: 'Move line down' },
      { keys: ['Shift', 'Alt', 'ArrowDown'], label: 'Copy line down' },
      { keys: ['Shift', 'Alt', 'ArrowUp'], label: 'Copy line up' },
      { keys: ['Mod', 'Shift', 'K'], label: 'Delete line' },
    ],
  },
];
