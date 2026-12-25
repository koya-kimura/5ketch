import { icon } from '../app/icons';
import { el } from '../app/util';
import { parseConsoleMessage, type ConsoleLevel } from './console-bridge';

const MAX_ROWS = 300;
const MAX_TEXT_LENGTH = 8000;

export interface ConsolePanel {
  el: HTMLElement;
  clear(): void;
  receive(data: unknown): void;
}

/** Fixed local console panel shown beneath the code editor. */
export function createConsolePanel(): ConsolePanel {
  const list = el('div', {
    class: 'console-list',
    role: 'log',
    'aria-live': 'polite',
    'aria-label': 'Console output',
  });

  function clear(): void {
    list.replaceChildren();
  }

  function append(level: ConsoleLevel, rawText: string): void {
    const text = rawText.length > MAX_TEXT_LENGTH ? `${rawText.slice(0, MAX_TEXT_LENGTH)}...` : rawText;
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.append(
      el('div', { class: `console-row console-row-${level}` }, el('span', { class: 'console-text' }, text)),
    );
    while (list.childElementCount > MAX_ROWS) list.firstElementChild?.remove();
    if (nearBottom) list.scrollTop = list.scrollHeight;
  }

  const root = el(
    'section',
    { class: 'editor-console', 'aria-label': 'Console' },
    el(
      'div',
      { class: 'console-header' },
      el('span', { class: 'console-title' }, 'CONSOLE'),
      el(
        'button',
        {
          class: 'console-clear',
          type: 'button',
          'aria-label': 'Clear console',
          onclick: () => clear(),
        },
        icon('close', 15),
      ),
    ),
    list,
  );

  function receive(data: unknown): void {
    const message = parseConsoleMessage(data);
    if (!message) return;
    if (message.level === 'clear') clear();
    else append(message.level, message.text);
  }

  return { el: root, clear, receive };
}
