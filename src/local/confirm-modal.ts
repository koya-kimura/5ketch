import { el } from '../app/util';

export interface ConfirmModalOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
}

/** Minimal local confirm dialog styled to match the studio (no native window.confirm). */
export function showConfirmModal({
  title,
  message,
  confirmLabel,
  cancelLabel = 'CANCEL',
}: ConfirmModalOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let settled = false;

    const cancelBtn = el('button', { class: 'modal-btn', type: 'button' }, cancelLabel);
    const confirmBtn = el('button', { class: 'modal-btn primary', type: 'button' }, confirmLabel);
    const panel = el(
      'div',
      {
        class: 'modal-panel',
        role: 'alertdialog',
        'aria-modal': 'true',
        'aria-labelledby': 'confirm-modal-title',
        'aria-describedby': 'confirm-modal-message',
      },
      el('div', { class: 'modal-title', id: 'confirm-modal-title' }, title),
      el('p', { class: 'modal-message', id: 'confirm-modal-message' }, message),
      el('div', { class: 'modal-actions' }, cancelBtn, confirmBtn),
    );
    const backdrop = el('div', { class: 'modal-backdrop' }, panel);

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
        return;
      }
      if (event.key === 'Tab') {
        if (event.shiftKey && document.activeElement === cancelBtn) {
          event.preventDefault();
          confirmBtn.focus();
        } else if (!event.shiftKey && document.activeElement === confirmBtn) {
          event.preventDefault();
          cancelBtn.focus();
        }
        return;
      }
      event.stopPropagation();
    };

    const cleanup = (): void => {
      window.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
      previousFocus?.focus();
    };

    const finish = (value: boolean): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    cancelBtn.addEventListener('click', () => finish(false));
    confirmBtn.addEventListener('click', () => finish(true));
    backdrop.addEventListener('pointerdown', (event) => {
      if (event.target === backdrop) finish(false);
    });
    window.addEventListener('keydown', onKeyDown, true);
    document.body.append(backdrop);
    cancelBtn.focus();
  });
}
