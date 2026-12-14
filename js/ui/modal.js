import { escapeHTML, trapFocus } from '../utils/dom.js';
import { icon } from './icons.js';

let activeCleanup = null;
let activeOnClose = null;
let lastFocused = null;
let lastFocusedId = null;
let confirmCleanup = null;
let confirmResolve = null;
let modalHistoryPushed = false;

function setBackgroundInert(inert) {
  const shell = document.getElementById('app-shell');
  if (shell && !shell.classList.contains('hidden')) {
    shell.inert = inert;
    shell.setAttribute('aria-hidden', String(inert));
  }
}

export function closeConfirmOverlay(result = false) {
  const existing = document.getElementById('confirm-modal-overlay');
  if (confirmCleanup) {
    confirmCleanup();
    confirmCleanup = null;
  }
  if (existing) existing.remove();
  // Always settle the pending confirmDialog() promise. Android Back and
  // closeModal() reach here without going through the dialog buttons;
  // leaving the promise pending would hang the caller's delete/save flow.
  if (confirmResolve) {
    const resolve = confirmResolve;
    confirmResolve = null;
    resolve(result);
  }
}

export function closeModal({ fromPopstate = false } = {}) {
  closeConfirmOverlay();
  const root = document.getElementById('modal-root');
  if (!root) return;
  const wasOpen = !root.classList.contains('hidden');

  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  const cb = activeOnClose;
  activeOnClose = null;

  root.classList.add('hidden');
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = '';

  setBackgroundInert(false);

  if (modalHistoryPushed) {
    modalHistoryPushed = false;
    if (!fromPopstate && wasOpen && history.state?.mizanModal) {
      try { history.back(); } catch { /* ignore */ }
    }
  }

  if (typeof cb === 'function') {
    try { cb(); } catch { /* ignore */ }
  }

  // Safely restore focus even if the original trigger button was re-rendered
  if (wasOpen) {
    let target = lastFocused && lastFocused.isConnected ? lastFocused : null;
    if (!target && lastFocusedId) target = document.getElementById(lastFocusedId);
    if (!target) target = document.getElementById('main-content');
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); } catch { /* ignore */ }
    }
  }
  lastFocused = null;
  lastFocusedId = null;
}

export function isModalOpen() {
  const root = document.getElementById('modal-root');
  return Boolean(root && !root.classList.contains('hidden')) || Boolean(document.getElementById('confirm-modal-overlay'));
}

/**
 * Open an accessible bottom sheet (mobile) / centered dialog (desktop).
 * Supports Android Back button via history state, background inertness, and optional headerActionHTML.
 */
export function openModal({ title, contentHTML = '', headerActionHTML = '', onMount = null, onClose = null, wide = false }) {
  const replacingOpenModal = isModalOpen() && modalHistoryPushed;
  closeModal({ fromPopstate: true });
  // Replacing one modal with another reuses the same history entry, so the
  // eventual close still pops it instead of leaving a dead Back press.
  if (replacingOpenModal) modalHistoryPushed = true;
  const root = document.getElementById('modal-root');
  if (!root) return null;

  lastFocused = document.activeElement;
  lastFocusedId = lastFocused?.id || null;
  activeOnClose = onClose;

  root.innerHTML = `
    <div class="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="modal-title-heading" tabindex="-1" ${wide ? 'style="max-width:600px"' : ''}>
      <div class="modal-header">
        <h2 class="modal-title" id="modal-title-heading">${escapeHTML(title)}</h2>
        <div class="modal-header-actions">
          ${headerActionHTML}
          <button type="button" class="icon-btn" id="modal-close-btn" aria-label="Close dialog">${icon('close', 20)}</button>
        </div>
      </div>
      <div class="modal-body" id="modal-body">${contentHTML}</div>
    </div>
  `;

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');
  setBackgroundInert(true);

  // Push lightweight modal state so Android hardware/gesture Back closes the modal cleanly
  try {
    if (!history.state?.mizanModal) {
      history.pushState({ ...(history.state || {}), mizanModal: true }, '', window.location.hash || '#home');
      modalHistoryPushed = true;
    }
  } catch {
    modalHistoryPushed = false;
  }

  const sheet = root.querySelector('.modal-sheet');
  const body = root.querySelector('#modal-body');
  const closeBtn = root.querySelector('#modal-close-btn');

  const handleClose = () => {
    closeModal();
  };

  const onBackdrop = (e) => {
    if (e.target === root) handleClose();
  };

  const onKeyDown = (e) => {
    if (document.getElementById('confirm-modal-overlay')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      handleClose();
    }
  };

  closeBtn.addEventListener('click', handleClose);
  root.addEventListener('click', onBackdrop);
  document.addEventListener('keydown', onKeyDown);
  const releaseTrap = trapFocus(sheet);

  activeCleanup = () => {
    root.removeEventListener('click', onBackdrop);
    document.removeEventListener('keydown', onKeyDown);
    releaseTrap();
  };

  if (typeof onMount === 'function') {
    onMount({ body, sheet, close: handleClose });
  }

  // Move initial focus cleanly into the modal (respecting [autofocus] if present)
  const initialFocus =
    sheet.querySelector('[autofocus]:not([disabled])') ||
    sheet.querySelector('input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])') ||
    sheet;
  if (initialFocus && typeof initialFocus.focus === 'function' && !sheet.contains(document.activeElement)) {
    try { initialFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
  }

  return { body, sheet, close: handleClose };
}

/**
 * Stacked confirmation dialog — renders cleanly above any currently open modal
 * so canceling a delete confirmation NEVER destroys unsaved form edits underneath!
 */
export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  closeConfirmOverlay();
  return new Promise((resolve) => {
    let settled = false;
    const prevFocus = document.activeElement;

    const overlay = document.createElement('div');
    overlay.id = 'confirm-modal-overlay';
    overlay.className = 'modal-root';
    overlay.style.zIndex = '180';
    overlay.innerHTML = `
      <div class="modal-sheet" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title-heading" aria-describedby="confirm-msg-desc" style="max-width:420px">
        <div class="modal-header">
          <h2 class="modal-title" id="confirm-title-heading">${escapeHTML(title)}</h2>
          <button type="button" class="icon-btn" id="confirm-close-x" aria-label="Close confirmation">${icon('close', 20)}</button>
        </div>
        <div class="modal-body">
          <p id="confirm-msg-desc" style="margin:0 0 18px;color:var(--text-secondary)">${escapeHTML(message)}</p>
          <div style="display:flex;gap:10px;justify-content:flex-end">
            <button type="button" class="btn btn-secondary" id="confirm-cancel-btn">Cancel</button>
            <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok-btn">${escapeHTML(confirmLabel)}</button>
          </div>
        </div>
      </div>
    `;

    confirmResolve = (val) => finish(val);
    const finish = (val) => {
      if (settled) return;
      settled = true;
      confirmResolve = null;
      closeConfirmOverlay(val);
      if (prevFocus && prevFocus.isConnected && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
      }
      resolve(val);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    };

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) finish(false);
    });
    document.addEventListener('keydown', onKeyDown, true);
    document.body.appendChild(overlay);

    const sheet = overlay.querySelector('.modal-sheet');
    const releaseTrap = trapFocus(sheet);
    confirmCleanup = () => {
      document.removeEventListener('keydown', onKeyDown, true);
      releaseTrap();
    };

    overlay.querySelector('#confirm-close-x').addEventListener('click', () => finish(false));
    overlay.querySelector('#confirm-cancel-btn').addEventListener('click', () => finish(false));
    overlay.querySelector('#confirm-ok-btn').addEventListener('click', () => finish(true));
    overlay.querySelector('#confirm-cancel-btn').focus();
  });
}
