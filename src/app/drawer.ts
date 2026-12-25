import { icon } from './icons';
import { el } from './util';

/**
 * Right-side drawer shared by gallery / viewer / studio.
 * Only one panel is open at a time; Esc closes it.
 */
export class Drawer {
  readonly el: HTMLElement;
  readonly body: HTMLElement;
  readonly titleEl: HTMLElement;
  current: string | null = null;
  onChange: ((name: string | null) => void) | null = null;

  constructor(options: { fullHeight?: boolean } = {}) {
    this.titleEl = el('span', { class: 'drawer-title' });
    this.body = el('div', { class: 'drawer-body' });
    const closeBtn = el(
      'button',
      { class: 'drawer-close', type: 'button', title: 'Close (Esc)', 'aria-label': 'Close panel' },
      icon('close', 20),
    );
    closeBtn.addEventListener('click', () => this.close());
    this.el = el(
      'aside',
      { class: `drawer hidden${options.fullHeight ? ' drawer-full' : ''}`, 'aria-hidden': 'true' },
      el('div', { class: 'drawer-header' }, this.titleEl, closeBtn),
      this.body,
    );
    window.addEventListener('keydown', this.onKeyDown);
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.current) this.close();
  };

  isOpen(name: string): boolean {
    return this.current === name;
  }

  open(name: string, title: string, content: Node): void {
    this.current = name;
    this.titleEl.textContent = title;
    this.body.replaceChildren(content);
    this.el.classList.remove('hidden');
    this.el.setAttribute('aria-hidden', 'false');
    this.onChange?.(name);
  }

  setContent(content: Node): void {
    this.body.replaceChildren(content);
  }

  toggle(name: string, title: string, buildContent: () => Node): void {
    if (this.current === name) {
      this.close();
      return;
    }
    this.open(name, title, buildContent());
  }

  close(): void {
    if (!this.current) return;
    this.current = null;
    this.el.classList.add('hidden');
    this.el.setAttribute('aria-hidden', 'true');
    this.body.replaceChildren();
    this.onChange?.(null);
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
