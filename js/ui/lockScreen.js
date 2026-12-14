import { store } from '../data/store.js';
import { verifyPin } from '../utils/crypto.js';
import { escapeHTML, haptic, trapFocus } from '../utils/dom.js';
import { icon } from './icons.js';
import { closeModal, openModal } from './modal.js';
import { showToast } from './toast.js';

let isLocked = false;
let hiddenAt = null;
let lockoutTimer = null;
let onUnlockCallback = null;
let activeKeyCleanup = null;
let activeTrapCleanup = null;

export function isAppLocked() {
  return isLocked;
}

function setShellVisibility(hidden) {
  const shell = document.getElementById('app-shell');
  const skip = document.querySelector('.skip-link');
  const onboarding = document.getElementById('onboarding-root');
  if (shell) {
    shell.classList.toggle('hidden', hidden);
    shell.inert = hidden;
    shell.setAttribute('aria-hidden', String(hidden));
  }
  if (skip) {
    skip.classList.toggle('hidden', hidden);
    skip.setAttribute('aria-hidden', String(hidden));
  }
  if (onboarding && hidden) {
    onboarding.classList.add('hidden');
    onboarding.setAttribute('aria-hidden', 'true');
  }
  if (hidden) {
    const main = document.getElementById('main-content');
    const banner = document.getElementById('reminder-banner');
    if (main) main.innerHTML = '';
    if (banner) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
    }
  }
}

export function lockAppNow() {
  if (!store.settings.lockEnabled || !store.settings.pinHash) return;
  closeModal();
  isLocked = true;
  setShellVisibility(true);
  renderLockScreen();
}

export function initAppLockLifecycle({ onUnlock } = {}) {
  onUnlockCallback = typeof onUnlock === 'function' ? onUnlock : null;

  if (store.settings.lockEnabled && store.settings.pinHash) {
    isLocked = true;
    setShellVisibility(true);
    renderLockScreen();
  }

  document.addEventListener('visibilitychange', () => {
    if (!store.settings.lockEnabled || !store.settings.pinHash) return;
    if (document.hidden) {
      hiddenAt = Date.now();
      // Always hide shell immediately on background so OS app-switcher snapshots never capture balances
      setShellVisibility(true);
      if (store.settings.autoLockMinutes === 0) {
        lockAppNow();
      }
    } else if (hiddenAt !== null) {
      const elapsedMs = Date.now() - hiddenAt;
      const limitMs = (store.settings.autoLockMinutes ?? 1) * 60_000;
      hiddenAt = null;
      if (isLocked || elapsedMs >= limitMs) {
        lockAppNow();
      } else {
        setShellVisibility(false);
        if (onUnlockCallback) onUnlockCallback();
      }
    }
  });
}

function cleanupLockListeners() {
  clearInterval(lockoutTimer);
  lockoutTimer = null;
  if (activeKeyCleanup) {
    activeKeyCleanup();
    activeKeyCleanup = null;
  }
  if (activeTrapCleanup) {
    activeTrapCleanup();
    activeTrapCleanup = null;
  }
}

function renderLockScreen() {
  const root = document.getElementById('lock-root');
  if (!root) return;

  cleanupLockListeners();

  if (!isLocked) {
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    setShellVisibility(false);
    if (onUnlockCallback) onUnlockCallback();
    return;
  }

  let entered = '';
  let errorMsg = '';
  let checking = false;
  let showingHelp = false;

  const getLockedOutSec = () => {
    const until = store.settings.pinLockoutUntil || 0;
    const now = Date.now();
    return until > now ? Math.ceil((until - now) / 1000) : 0;
  };

  const syncVisuals = () => {
    const lockedOutSec = getLockedOutSec();
    const dotsEl = root.querySelector('#lock-pin-dots');
    const errEl = root.querySelector('#lock-error-msg');
    const unlockBtn = root.querySelector('#pin-unlock-btn');
    const padBtns = root.querySelectorAll('[data-pin]');

    const displayErr = lockedOutSec > 0
      ? `Too many attempts. Try again in ${lockedOutSec}s.`
      : errorMsg;

    if (dotsEl) {
      const dotCount = Math.min(6, Math.max(4, entered.length));
      dotsEl.setAttribute('aria-label', `${entered.length} digits entered`);
      dotsEl.innerHTML = Array.from({ length: dotCount }, (_, i) => {
        const filled = i < entered.length;
        return `<span class="pin-dot ${filled ? 'filled' : ''} ${displayErr && !lockedOutSec ? 'error' : ''}"></span>`;
      }).join('');
    }
    if (errEl) {
      errEl.textContent = displayErr;
    }
    if (unlockBtn) {
      unlockBtn.disabled = entered.length < 4 || lockedOutSec > 0 || checking;
      unlockBtn.textContent = checking ? 'Checking...' : 'Unlock';
    }
    padBtns.forEach((b) => {
      b.disabled = lockedOutSec > 0 || checking;
    });
  };

  const tryUnlock = async () => {
    if (checking || entered.length < 4) return;
    if (getLockedOutSec() > 0) return;

    checking = true;
    syncVisuals();
    try {
      const ok = await verifyPin(
        entered,
        store.settings.pinHash,
        store.settings.pinSalt,
        store.settings.pinIterations
      );
      if (ok) {
        await store.setSettings({ pinFailedAttempts: 0, pinLockoutUntil: 0 });
        isLocked = false;
        renderLockScreen();
        return;
      }

      haptic([40, 40, 40]);
      const fails = (store.settings.pinFailedAttempts || 0) + 1;
      let lockoutUntil = 0;
      if (fails >= 5) {
        const waitSec = Math.min(300, 15 * 2 ** (fails - 5));
        lockoutUntil = Date.now() + waitSec * 1000;
      }
      await store.setSettings({ pinFailedAttempts: fails, pinLockoutUntil: lockoutUntil });
      entered = '';
      errorMsg = lockoutUntil > 0
        ? `Too many attempts. Locked for ${Math.ceil((lockoutUntil - Date.now()) / 1000)}s.`
        : 'Incorrect PIN. Please try again.';
    } catch (err) {
      entered = '';
      errorMsg = err?.message || 'Unable to verify PIN in this browser context.';
    } finally {
      checking = false;
      if (isLocked) syncVisuals();
    }
  };

  const handleDigit = (val) => {
    if (checking || getLockedOutSec() > 0) return;
    haptic(8);
    errorMsg = '';
    if (val === 'CLEAR') {
      entered = '';
      syncVisuals();
      return;
    }
    if (val === 'BACK') {
      entered = entered.slice(0, -1);
      syncVisuals();
      return;
    }
    if (entered.length < 6) {
      entered += val;
      syncVisuals();
    }
  };

  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');
  root.innerHTML = `
    <div class="lock-card" role="dialog" aria-modal="true" aria-label="App lock screen">
      <div style="width:56px;height:56px;margin:0 auto 12px;border-radius:16px;background:var(--primary-soft);color:var(--primary);display:flex;align-items:center;justify-content:center">
        ${icon('lock', 28)}
      </div>
      <h1 style="margin:0;font-size:1.3rem">Mizan is Locked</h1>
      <p style="margin:4px 0 0;color:var(--text-muted);font-size:0.86rem">Enter your PIN to view your finances</p>

      <div class="pin-dots" id="lock-pin-dots" aria-label="0 digits entered"></div>
      <div class="lock-error" id="lock-error-msg" role="alert"></div>

      <div class="pin-pad">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" class="pin-key" data-pin="${n}">${n}</button>`).join('')}
        <button type="button" class="pin-key pin-key-ghost" data-pin="CLEAR">Clear</button>
        <button type="button" class="pin-key" data-pin="0">0</button>
        <button type="button" class="pin-key pin-key-ghost" data-pin="BACK" aria-label="Backspace">${icon('backspace', 22)}</button>
      </div>

      <div style="margin-top:16px">
        <button type="button" class="btn btn-primary btn-block" id="pin-unlock-btn" disabled>Unlock</button>
      </div>

      <div style="margin-top:12px">
        <button type="button" class="link-btn" id="lock-forgot-btn" style="font-size:0.8rem">Forgot PIN?</button>
        <div id="lock-forgot-info" class="hidden" style="margin-top:8px;padding:10px;border-radius:10px;background:var(--surface);border:1px solid var(--border);text-align:left;font-size:0.78rem;color:var(--text-secondary)">
          Mizan is 100% offline with no server, so PINs cannot be emailed or reset remotely. If you exported a JSON backup file, you can clear browser site data for Mizan and restore your backup on setup.
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-pin]').forEach((btn) => {
    btn.addEventListener('click', () => handleDigit(btn.dataset.pin));
  });
  root.querySelector('#pin-unlock-btn').addEventListener('click', tryUnlock);
  root.querySelector('#lock-forgot-btn').addEventListener('click', () => {
    showingHelp = !showingHelp;
    root.querySelector('#lock-forgot-info')?.classList.toggle('hidden', !showingHelp);
  });

  // Hardware keyboard support for PIN entry
  const onKeyDown = (e) => {
    if (!isLocked) return;
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); handleDigit(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); handleDigit('BACK'); }
    else if (e.key === 'Escape') { e.preventDefault(); handleDigit('CLEAR'); }
    else if (e.key === 'Enter') { e.preventDefault(); tryUnlock(); }
  };
  document.addEventListener('keydown', onKeyDown);
  activeKeyCleanup = () => document.removeEventListener('keydown', onKeyDown);

  const lockCard = root.querySelector('.lock-card');
  if (lockCard) activeTrapCleanup = trapFocus(lockCard);

  // Non-thrashing 1s countdown ticker (only updates textContent, never destroys focus!)
  lockoutTimer = setInterval(() => {
    if (!isLocked) return;
    const until = store.settings.pinLockoutUntil || 0;
    if (until > 0) {
      if (Date.now() >= until) {
        store.setSetting('pinLockoutUntil', 0).catch(() => {});
        errorMsg = '';
      }
      syncVisuals();
    }
  }, 1000);

  syncVisuals();
}

/**
 * Prompt the user to verify their current PIN before sensitive Settings actions
 * (disabling PIN, changing PIN, exporting/importing backups, resetting data).
 * Returns Promise<boolean>. Immediately resolves true if PIN lock is not enabled.
 */
export function requirePinVerification(actionLabel = 'continue') {
  if (!store.settings.lockEnabled || !store.settings.pinHash) {
    return Promise.resolve(true);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    openModal({
      title: 'Confirm Your PIN',
      contentHTML: `
        <form id="verify-pin-form" class="form-stack">
          <p class="field-hint" style="margin:0">Enter your current PIN to ${escapeHTML(actionLabel)}.</p>
          <div class="field">
            <label for="vp-input">Current PIN</label>
            <input id="vp-input" type="password" inputmode="numeric" autocomplete="current-password" pattern="[0-9]{4,6}" minlength="4" maxlength="6" class="input" required placeholder="••••" autofocus>
          </div>
          <div id="vp-err" class="lock-error" role="alert"></div>
          <div style="display:flex;gap:10px;justify-content:flex-end">
            <button type="button" class="btn btn-secondary" id="vp-cancel">Cancel</button>
            <button type="submit" class="btn btn-primary" id="vp-submit">Verify</button>
          </div>
        </form>
      `,
      onClose: () => finish(false),
      onMount: ({ body, close }) => {
        const input = body.querySelector('#vp-input');
        const errEl = body.querySelector('#vp-err');
        const submitBtn = body.querySelector('#vp-submit');
        body.querySelector('#vp-cancel').addEventListener('click', () => {
          finish(false);
          close();
        });

        let verifying = false;
        body.querySelector('#verify-pin-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          if (verifying) return;
          const until = store.settings.pinLockoutUntil || 0;
          if (until > Date.now()) {
            const sec = Math.ceil((until - Date.now()) / 1000);
            errEl.textContent = `Too many attempts. Try again in ${sec}s.`;
            return;
          }
          const pin = input.value.trim();
          verifying = true;
          submitBtn.disabled = true;
          try {
            const ok = await verifyPin(pin, store.settings.pinHash, store.settings.pinSalt, store.settings.pinIterations);
            if (ok) {
              await store.setSettings({ pinFailedAttempts: 0, pinLockoutUntil: 0 });
              finish(true);
              close();
            } else {
              const fails = (store.settings.pinFailedAttempts || 0) + 1;
              let lockoutUntil = 0;
              if (fails >= 5) {
                lockoutUntil = Date.now() + Math.min(300, 15 * 2 ** (fails - 5)) * 1000;
              }
              await store.setSettings({ pinFailedAttempts: fails, pinLockoutUntil: lockoutUntil });
              input.value = '';
              errEl.textContent = lockoutUntil > 0
                ? 'Too many failed attempts. Please wait before trying again.'
                : 'Incorrect PIN.';
              input.focus();
            }
          } catch (err) {
            showToast(err.message || 'PIN verification failed', { variant: 'danger' });
          } finally {
            verifying = false;
            submitBtn.disabled = false;
          }
        });
      },
    });
  });
}
