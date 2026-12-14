import { store } from './data/store.js';
import { requestPersistentStorage } from './data/db.js';
import { icon } from './ui/icons.js';
import { showToast } from './ui/toast.js';
import { openQuickAdd } from './ui/quickAdd.js';
import { closeModal, closeConfirmOverlay, isModalOpen } from './ui/modal.js';
import { renderOnboardingIfNeeded } from './ui/onboarding.js';
import { initAppLockLifecycle, lockAppNow, isAppLocked } from './ui/lockScreen.js';
import { startReminderWatcher, renderReminderBanner } from './ui/reminders.js';
import { renderHomeView } from './views/homeView.js';
import { renderTransactionsView, setTransactionsFilter } from './views/transactionsView.js';
import { renderPlanningView, setPlanningTab } from './views/planningView.js';
import { renderReportsView } from './views/reportsView.js';
import { renderSettingsView } from './views/settingsView.js';

const ROUTES = [
  { id: 'home', label: 'Home', iconName: 'home' },
  { id: 'transactions', label: 'Activity', iconName: 'list' },
  { id: 'planning', label: 'Plan', iconName: 'target' },
  { id: 'reports', label: 'Reports', iconName: 'chart' },
  { id: 'settings', label: 'Settings', iconName: 'settings' },
];

let currentRoute = 'home';
let deferredInstallPrompt = null;
let navMounted = false;

export function canInstallPWA() {
  return Boolean(deferredInstallPrompt);
}

export function isStandalonePWA() {
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

export async function promptInstallPWA() {
  if (!deferredInstallPrompt) return false;
  try {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    if (choice?.outcome === 'accepted') {
      showToast('Mizan installed on your device!');
      renderActiveRoute();
      return true;
    }
  } catch {
    // Ignore install prompt errors
  }
  return false;
}

function applyTheme(themePref = store.settings.theme) {
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolved = themePref === 'system' ? (prefersDark ? 'dark' : 'light') : themePref;
  document.documentElement.setAttribute('data-theme', resolved);
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) {
    metaTheme.setAttribute('content', resolved === 'dark' ? '#0b1120' : '#047857');
  }
}

function applyPrivacyMode() {
  const hidden = Boolean(store.settings.privacyMode);
  document.body.classList.toggle('privacy-blur', hidden);
  const eyeIcon = icon(hidden ? 'eyeOff' : 'eye', 19);
  const topBtn = document.getElementById('topbar-privacy-btn');
  const sideBtn = document.getElementById('sidebar-privacy-btn');
  const sideIcon = document.getElementById('sidebar-privacy-icon');
  if (topBtn) {
    topBtn.innerHTML = eyeIcon;
    topBtn.setAttribute('aria-pressed', String(hidden));
    topBtn.setAttribute('aria-label', hidden ? 'Show money amounts' : 'Hide money amounts');
  }
  if (sideBtn) {
    sideBtn.setAttribute('aria-pressed', String(hidden));
    const labelSpan = sideBtn.querySelector('span:last-child');
    if (labelSpan) labelSpan.textContent = hidden ? 'Show Amounts' : 'Hide Amounts';
  }
  if (sideIcon) sideIcon.innerHTML = eyeIcon;
}

function refreshShellControls() {
  applyPrivacyMode();
  const lockedEnabled = Boolean(store.settings.lockEnabled && store.settings.pinHash);
  const topLock = document.getElementById('topbar-lock-btn');
  const sideLock = document.getElementById('sidebar-lock-btn');
  if (topLock) {
    topLock.innerHTML = icon('lock', 19);
    topLock.classList.toggle('hidden', !lockedEnabled);
  }
  if (sideLock) {
    sideLock.classList.toggle('hidden', !lockedEnabled);
  }
  const sideLockIcon = document.getElementById('sidebar-lock-icon');
  if (sideLockIcon) sideLockIcon.innerHTML = icon('lock', 18);

  const topSettings = document.getElementById('topbar-settings-btn');
  if (topSettings) {
    topSettings.innerHTML = icon('settings', 20);
    topSettings.style.color = currentRoute === 'settings' ? 'var(--primary)' : '';
    topSettings.setAttribute('aria-current', currentRoute === 'settings' ? 'page' : 'false');
  }

  const sideAddIcon = document.getElementById('sidebar-add-icon');
  if (sideAddIcon) sideAddIcon.innerHTML = icon('plus', 18);
}

/**
 * Mount sidebar & bottom navigation ONCE at boot so route changes never destroy focus
 * or re-bind 10+ listeners on every render.
 */
function mountNavigationOnce() {
  if (navMounted) return;
  navMounted = true;

  const sidebarNav = document.getElementById('sidebar-nav');
  if (sidebarNav) {
    sidebarNav.innerHTML = ROUTES.map((r) => `
      <button type="button" class="sidebar-nav-item" data-route="${r.id}">
        ${icon(r.iconName, 20)}
        <span>${r.label}</span>
      </button>
    `).join('');
    sidebarNav.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-route]');
      if (btn) navigate(btn.dataset.route);
    });
  }

  const bottomNav = document.getElementById('bottom-nav');
  if (bottomNav) {
    const mobileTabs = [
      ROUTES[0], // Home
      ROUTES[1], // Activity
      null,      // Center FAB (+)
      ROUTES[2], // Plan
      ROUTES[3], // Reports
    ];
    bottomNav.innerHTML = mobileTabs.map((r) => {
      if (!r) {
        return `
          <div class="bottom-nav-fab-wrap">
            <button type="button" class="bottom-nav-fab" id="mobile-fab-add" aria-label="Add transaction in under 5 seconds">
              ${icon('plus', 26)}
            </button>
          </div>
        `;
      }
      return `
        <button type="button" class="bottom-nav-item" data-route="${r.id}">
          ${icon(r.iconName, 22)}
          <span>${r.label}</span>
        </button>
      `;
    }).join('');

    bottomNav.addEventListener('click', (e) => {
      if (e.target.closest('#mobile-fab-add')) {
        openQuickAdd({ initialType: 'expense', onOpenSettings: () => navigate('settings') });
        return;
      }
      const btn = e.target.closest('[data-route]');
      if (btn) navigate(btn.dataset.route);
    });
  }
}

function updateNavigationActiveState() {
  mountNavigationOnce();
  document.querySelectorAll('.sidebar-nav-item[data-route], .bottom-nav-item[data-route]').forEach((btn) => {
    const active = btn.dataset.route === currentRoute;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-current', active ? 'page' : 'false');
  });

  const routeObj = ROUTES.find((r) => r.id === currentRoute) || ROUTES[0];
  const titleEl = document.getElementById('topbar-title');
  if (titleEl) titleEl.textContent = routeObj.label;
  document.title = `${routeObj.label} — Mizan`;

  refreshShellControls();
}

function renderActiveRoute() {
  const main = document.getElementById('main-content');
  if (!main) return;

  // Never populate sensitive financial data into the DOM while locked
  if (isAppLocked()) {
    main.innerHTML = '';
    return;
  }

  updateNavigationActiveState();
  renderReminderBanner();
  renderOnboardingIfNeeded();

  if (currentRoute === 'home') {
    renderHomeView(main, { navigate, canInstallPWA, promptInstallPWA });
  } else if (currentRoute === 'transactions') {
    renderTransactionsView(main);
  } else if (currentRoute === 'planning') {
    renderPlanningView(main, { navigate });
  } else if (currentRoute === 'reports') {
    renderReportsView(main, { navigate });
  } else if (currentRoute === 'settings') {
    renderSettingsView(main, {
      applyTheme,
      refreshShell: refreshShellControls,
      canInstallPWA,
      isStandalonePWA,
      promptInstallPWA,
    });
  }
}

export function navigate(routeId, params = {}, { fromHistory = false } = {}) {
  if (!ROUTES.some((r) => r.id === routeId)) routeId = 'home';
  const changed = routeId !== currentRoute;
  currentRoute = routeId;

  if (routeId === 'transactions' && params.accountId) {
    setTransactionsFilter({ accountId: params.accountId });
  }
  if (routeId === 'planning' && params.tab) {
    setPlanningTab(params.tab);
  }

  if (!fromHistory && window.location.hash !== `#${routeId}`) {
    try {
      history.pushState({ route: routeId }, '', `#${routeId}`);
    } catch {
      window.location.hash = `#${routeId}`;
    }
  }

  renderActiveRoute();
  if (changed) {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

function bindGlobalEvents() {
  const togglePrivacy = () => store.setSetting('privacyMode', !store.settings.privacyMode);
  document.getElementById('topbar-privacy-btn')?.addEventListener('click', togglePrivacy);
  document.getElementById('sidebar-privacy-btn')?.addEventListener('click', togglePrivacy);
  document.getElementById('topbar-lock-btn')?.addEventListener('click', () => lockAppNow());
  document.getElementById('sidebar-lock-btn')?.addEventListener('click', () => lockAppNow());
  document.getElementById('topbar-settings-btn')?.addEventListener('click', () => navigate('settings'));
  document.getElementById('sidebar-add-btn')?.addEventListener('click', () =>
    openQuickAdd({ initialType: 'expense', onOpenSettings: () => navigate('settings') })
  );

  // Android PWA install prompt capture
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (!isAppLocked() && (currentRoute === 'home' || currentRoute === 'settings')) {
      renderActiveRoute();
    }
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    if (!isAppLocked()) renderActiveRoute();
  });

  // Android hardware / gesture Back button & PWA shortcut routing
  window.addEventListener('popstate', () => {
    if (isAppLocked()) return;
    if (document.getElementById('confirm-modal-overlay')) {
      closeConfirmOverlay();
      return;
    }
    if (isModalOpen()) {
      closeModal({ fromPopstate: true });
      return;
    }
    const hash = window.location.hash.replace('#', '');
    if (hash === 'add') {
      if (!isModalOpen()) openQuickAdd({ initialType: 'expense', onOpenSettings: () => navigate('settings') });
      return;
    }
    const target = ROUTES.some((r) => r.id === hash) ? hash : 'home';
    if (target !== currentRoute) {
      navigate(target, {}, { fromHistory: true });
    }
  });

  window.addEventListener('hashchange', () => {
    if (isAppLocked()) return;
    const hash = window.location.hash.replace('#', '');
    if (hash === 'add' && store.settings.onboardingDone && !isModalOpen()) {
      openQuickAdd({ initialType: 'expense', onOpenSettings: () => navigate('settings') });
    } else if (ROUTES.some((r) => r.id === hash) && hash !== currentRoute) {
      navigate(hash, {}, { fromHistory: true });
    }
  });

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (store.settings.theme === 'system') applyTheme('system');
    });
  }

  // Global keyboard shortcut: press "n" (or Alt+N) outside inputs/contenteditable to open Quick Add
  document.addEventListener('keydown', (e) => {
    if (isAppLocked() || !store.settings.onboardingDone || isModalOpen()) return;
    const el = document.activeElement;
    const tag = el?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
    if ((e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      openQuickAdd({ initialType: 'expense', onOpenSettings: () => navigate('settings') });
    }
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    navigator.serviceWorker.register('./sw.js').then((reg) => {
      const promptUpdate = (worker) => {
        if (!worker) return;
        showToast('A newer version of Mizan is ready.', {
          duration: 10_000,
          actionLabel: 'Update',
          onAction: () => worker.postMessage({ type: 'SKIP_WAITING' }),
        });
      };

      if (reg.waiting) promptUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            promptUpdate(installing);
          }
        });
      });
    }).catch((err) => {
      console.warn('Service worker registration skipped:', err);
    });
  }
}

async function boot() {
  await store.init();
  requestPersistentStorage();
  applyTheme(store.settings.theme);
  mountNavigationOnce();
  bindGlobalEvents();
  initAppLockLifecycle({ onUnlock: renderActiveRoute });

  const initialHash = window.location.hash.replace('#', '');
  if (initialHash === 'add') {
    currentRoute = 'home';
  } else if (ROUTES.some((r) => r.id === initialHash)) {
    currentRoute = initialHash;
  }

  try {
    history.replaceState({ route: currentRoute }, '', `#${currentRoute}`);
  } catch { /* ignore */ }

  store.subscribe((event, _store, meta) => {
    applyTheme(store.settings.theme);
    if (isAppLocked()) return;

    // Granular updates for lightweight settings avoid full DOM teardown
    if (event === 'settings' && meta?.keys) {
      const keys = meta.keys;
      if (keys.every((k) => k === 'theme')) return;
      // privacyMode intentionally falls through to a full re-render:
      // aria-labels and plain-text amounts (goal pacing, chart tooltips)
      // must be redacted too, not just CSS-blurred .money-sensitive nodes.
      if (keys.every((k) => k === 'snoozedReminders')) {
        renderReminderBanner();
        return;
      }
      if (keys.every((k) => k === 'pinFailedAttempts' || k === 'pinLockoutUntil' || k === 'lastAccountId')) {
        return;
      }
    }

    renderActiveRoute();
  });

  renderActiveRoute();
  startReminderWatcher();
  registerServiceWorker();

  if (initialHash === 'add' && store.settings.onboardingDone && !isAppLocked()) {
    openQuickAdd({ initialType: 'expense', onOpenSettings: () => navigate('settings') });
  }
}

boot().catch((err) => {
  console.error('Mizan failed to boot:', err);
  const main = document.getElementById('main-content');
  if (main) {
    main.innerHTML = `<div class="card"><h2>Could not start Mizan</h2><p>Please make sure browser storage (IndexedDB) is enabled.</p></div>`;
  }
});
