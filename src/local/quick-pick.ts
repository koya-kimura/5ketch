import { el } from '../app/util';
import { icon } from '../app/icons';

export interface QuickPickItem {
  id: string;
  label: string;
  detail?: string;
  hint?: string;
}

export interface QuickPickOptions {
  title: string;
  placeholder: string;
  items: QuickPickItem[];
  emptyText?: string;
}

/** Local-only command palette / quick open overlay. */
export class QuickPick {
  private backdrop: HTMLElement | null = null;
  private list: HTMLElement | null = null;
  private options: QuickPickOptions | null = null;
  private all: QuickPickItem[] = [];
  private filtered: QuickPickItem[] = [];
  private active = 0;
  private resolver: ((item: QuickPickItem | null) => void) | null = null;

  constructor(private readonly host: HTMLElement) {}

  get isOpen(): boolean {
    return this.backdrop !== null;
  }

  choose(options: QuickPickOptions): Promise<QuickPickItem | null> {
    this.dismiss(null);
    this.options = options;
    this.all = options.items.slice();
    this.active = 0;

    const input = el('input', {
      class: 'quick-pick-input',
      type: 'text',
      spellcheck: 'false',
      autocomplete: 'off',
      placeholder: options.placeholder,
      'aria-label': options.title,
    });
    const list = el('div', { class: 'quick-pick-list', role: 'listbox', 'aria-label': options.title });
    this.list = list;
    const panel = el(
      'div',
      { class: 'quick-pick-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': options.title },
      el('div', { class: 'quick-pick-input-row' }, icon('search', 17), input),
      list,
    );
    const backdrop = el('div', { class: 'quick-pick-backdrop' }, panel);
    this.backdrop = backdrop;
    backdrop.addEventListener('mousedown', (event) => {
      if (event.target === backdrop) this.close(null);
    });

    input.addEventListener('input', () => {
      this.filter(input.value);
    });
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        this.close(null);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (this.filtered.length === 0) return;
        this.active = (this.active + 1) % this.filtered.length;
        this.renderList();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (this.filtered.length === 0) return;
        this.active = (this.active - 1 + this.filtered.length) % this.filtered.length;
        this.renderList();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const item = this.filtered[this.active] || null;
        if (item) this.close(item);
      }
    });

    this.host.append(backdrop);
    this.filter('');
    input.focus();
    return new Promise((resolve) => {
      this.resolver = resolve;
    });
  }

  close(item: QuickPickItem | null = null): void {
    this.dismiss(item);
  }

  private dismiss(item: QuickPickItem | null): void {
    const resolve = this.resolver;
    this.resolver = null;
    this.backdrop?.remove();
    this.backdrop = null;
    this.list = null;
    this.options = null;
    this.all = [];
    this.filtered = [];
    this.active = 0;
    if (resolve) resolve(item);
  }

  private score(item: QuickPickItem, q: string): number {
    if (!q) return 1;
    const label = item.label.toLowerCase();
    const words = label.split(/[\s:+/]+/).filter(Boolean);
    if (label === q || words.includes(q)) return 5;
    if (label.startsWith(q)) return 4;
    if (words.some((word) => word.startsWith(q))) return 3;
    if (label.includes(q)) return 2;
    const extra = `${item.detail ?? ''} ${item.hint ?? ''}`.toLowerCase();
    return extra.includes(q) ? 1 : 0;
  }

  private filter(query: string): void {
    const q = query.trim().toLowerCase();
    const scored = this.all
      .map((item, index) => ({ item, index, score: this.score(item, q) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.index - b.index);
    this.filtered = scored.map((entry) => entry.item);
    this.active = 0;
    this.renderList();
  }

  private renderList(): void {
    const list = this.list;
    if (!list) return;
    list.replaceChildren();
    if (this.filtered.length === 0) {
      list.append(el('div', { class: 'quick-pick-empty' }, this.options?.emptyText || 'NO MATCHES'));
      return;
    }
    this.filtered.forEach((item, index) => {
      const row = el(
        'button',
        {
          class: `quick-pick-item${index === this.active ? ' active' : ''}`,
          type: 'button',
          role: 'option',
          'aria-selected': String(index === this.active),
        },
        el('span', { class: 'quick-pick-label' }, item.label),
        item.hint ? el('span', { class: 'quick-pick-hint' }, item.hint) : null,
        item.detail ? el('span', { class: 'quick-pick-detail' }, item.detail) : null,
      );
      row.addEventListener('mouseenter', () => {
        if (this.active === index) return;
        this.active = index;
        this.renderList();
      });
      row.addEventListener('click', () => this.close(item));
      list.append(row);
    });
    const activeEl = list.children[this.active] as HTMLElement | undefined;
    activeEl?.scrollIntoView({ block: 'nearest' });
  }
}
