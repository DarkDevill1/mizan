import { escapeHTML } from '../utils/dom.js';

/**
 * Show a non-blocking toast notification with optional Undo/action button.
 * - Individual toasts carry their own live region (no conflicting nested live regions).
 * - Actionable toasts default to 6000ms so keyboard/screen-reader users can comfortably hit Undo.
 * - Pauses auto-dismiss on hover or keyboard focus.
 */
export function showToast(message, { variant = 'default', duration = null, actionLabel = null, onAction = null } = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return;

  const effectiveDuration = duration ?? (actionLabel ? 6000 : 3400);
  const toast = document.createElement('div');
  toast.className = `toast ${variant === 'warn' ? 'toast-warn' : variant === 'danger' ? 'toast-danger' : ''}`;
  const isUrgent = variant === 'danger' || variant === 'warn';
  toast.setAttribute('role', isUrgent ? 'alert' : 'status');
  toast.setAttribute('aria-live', isUrgent ? 'assertive' : 'polite');
  toast.setAttribute('aria-atomic', 'true');

  toast.innerHTML = `<span>${escapeHTML(message)}</span>`;

  let timer = null;
  const dismiss = () => {
    clearTimeout(timer);
    toast.remove();
  };
  const startTimer = () => {
    clearTimeout(timer);
    timer = setTimeout(dismiss, effectiveDuration);
  };

  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      dismiss();
      onAction();
    });
    toast.appendChild(btn);
  }

  toast.addEventListener('mouseenter', () => clearTimeout(timer));
  toast.addEventListener('focusin', () => clearTimeout(timer));
  toast.addEventListener('mouseleave', startTimer);
  toast.addEventListener('focusout', startTimer);

  root.appendChild(toast);
  startTimer();
  return dismiss;
}
