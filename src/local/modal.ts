import { el } from '../app/util';

export interface ConfirmModalOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
}

export interface PromptModalOptions {
  title: string;
  message?: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface ChoiceModalOption {
  value: string;
  label: string;
  primary?: boolean;
}

export interface ChoiceModalOptions {
  title: string;
  message: string;
  choices: ChoiceModalOption[];
  cancelLabel?: string;
}

interface ModalOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel: string;
  input?: { initialValue: string; placeholder: string };
  choices?: ChoiceModalOption[];
}

function openModal(options: ModalOptions): Promise<boolean | string | null> {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let settled = false;

    const input = options.input
      ? el('input', {
          class: 'modal-input',
          type: 'text',
          spellcheck: 'false',
          autocomplete: 'off',
          placeholder: options.input.placeholder,
          'aria-label': options.title,
        })
      : null;
    if (input) input.value = options.input!.initialValue;

    const cancelBtn = el('button', { class: 'modal-btn', type: 'button' }, options.cancelLabel);
    const confirmBtn =
      options.choices || !options.confirmLabel
        ? null
        : el('button', { class: 'modal-btn primary', type: 'button' }, options.confirmLabel);
    const choiceButtons: Array<{ button: HTMLButtonElement; value: string }> = [];
    for (const choice of options.choices || []) {
      const button = el(
        'button',
        { class: `modal-btn${choice.primary ? ' primary' : ''}`, type: 'button' },
        choice.label,
      );
      button.addEventListener('click', () => finish(choice.value));
      choiceButtons.push({ button, value: choice.value });
    }
    const actions = el(
      'div',
      { class: 'modal-actions' },
      cancelBtn,
      ...(confirmBtn ? [confirmBtn] : []),
      ...choiceButtons.map((item) => item.button),
    );
    const panel = el(
      'div',
      {
        class: 'modal-panel',
        role: 'alertdialog',
        'aria-modal': 'true',
        'aria-labelledby': 'modal-title',
        'aria-describedby': options.message ? 'modal-message' : undefined,
      },
      el('div', { class: 'modal-title', id: 'modal-title' }, options.title),
      options.message ? el('p', { class: 'modal-message', id: 'modal-message' }, options.message) : null,
      input,
      actions,
    );
    const backdrop = el('div', { class: 'modal-backdrop' }, panel);
    const focusables: HTMLElement[] = [
      ...(input ? [input] : []),
      cancelBtn,
      ...(confirmBtn ? [confirmBtn] : []),
      ...choiceButtons.map((item) => item.button),
    ];

    const cleanup = (): void => {
      window.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
      previousFocus?.focus();
    };

    const finish = (value: boolean | string | null): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const cancelled = (): null | false => (input || options.choices ? null : false);

    const submit = (): void => {
      if (input) finish(input.value);
      else finish(true);
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(cancelled());
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        const current = focusables.indexOf(document.activeElement as HTMLElement);
        const delta = event.shiftKey ? -1 : 1;
        const next = current < 0 ? 0 : (current + delta + focusables.length) % focusables.length;
        focusables[next].focus();
        return;
      }
      if (input && event.key === 'Enter' && document.activeElement === input) {
        event.preventDefault();
        event.stopPropagation();
        submit();
        return;
      }
      if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) {
        event.preventDefault();
        event.stopPropagation();
        event.target.click();
        return;
      }
      event.stopPropagation();
    };

    cancelBtn.addEventListener('click', () => finish(cancelled()));
    confirmBtn?.addEventListener('click', submit);
    backdrop.addEventListener('pointerdown', (event) => {
      if (event.target === backdrop) finish(cancelled());
    });
    window.addEventListener('keydown', onKeyDown, true);
    document.body.append(backdrop);
    if (input) {
      input.focus();
      input.select();
    } else if (choiceButtons.length > 0) {
      (choiceButtons.find((item) => item.button.classList.contains('primary')) || choiceButtons[0]).button.focus();
    } else {
      cancelBtn.focus();
    }
  });
}

/** Minimal local confirm dialog styled to match the studio (no native window.confirm). */
export async function showConfirmModal({
  title,
  message,
  confirmLabel,
  cancelLabel = 'CANCEL',
}: ConfirmModalOptions): Promise<boolean> {
  const result = await openModal({ title, message, confirmLabel, cancelLabel });
  return result === true;
}

/** Minimal local prompt dialog styled to match the studio (no native window.prompt). */
export async function showPromptModal({
  title,
  message,
  initialValue = '',
  placeholder = '',
  confirmLabel = 'OK',
  cancelLabel = 'CANCEL',
}: PromptModalOptions): Promise<string | null> {
  const result = await openModal({
    title,
    message,
    confirmLabel,
    cancelLabel,
    input: { initialValue, placeholder },
  });
  return typeof result === 'string' ? result : null;
}

/** Minimal local choice dialog styled to match the studio. Resolves to the chosen value or null. */
export async function showChoiceModal({
  title,
  message,
  choices,
  cancelLabel = 'CANCEL',
}: ChoiceModalOptions): Promise<string | null> {
  const result = await openModal({ title, message, choices, cancelLabel });
  return typeof result === 'string' ? result : null;
}
