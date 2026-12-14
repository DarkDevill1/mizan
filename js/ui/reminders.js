import { store } from '../data/store.js';
import { formatMinor } from '../utils/money.js';
import { escapeHTML } from '../utils/dom.js';
import { icon } from './icons.js';
import { showToast } from './toast.js';
import { isAppLocked } from './lockScreen.js';

let intervalHandle = null;
const notifiedSessionIds = new Set();

export function renderReminderBanner() {
  const banner = document.getElementById('reminder-banner');
  if (!banner) return;

  if (!store.settings.onboardingDone || isAppLocked()) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    return;
  }

  const due = store.getDueReminders();
  if (due.length === 0) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    return;
  }

  const first = due[0];
  const rec = first.recurring;
  const dueLabel = first.isOverdue
    ? `Overdue by ${Math.abs(first.daysUntil)} day${Math.abs(first.daysUntil) === 1 ? '' : 's'}`
    : first.isToday
      ? 'Due today'
      : `Due in ${first.daysUntil} day${first.daysUntil === 1 ? '' : 's'}`;

  banner.classList.remove('hidden');
  banner.innerHTML = `
    <div class="reminder-banner-info">
      <div style="color:var(--warn);flex-shrink:0">${icon('bell', 20)}</div>
      <div style="min-width:0">
        <div class="reminder-banner-title">
          ${escapeHTML(rec.title)} · <span class="money money-sensitive">${escapeHTML(formatMinor(rec.amount, rec.currency))}</span>
          ${due.length > 1 ? `<span class="badge badge-warn" style="margin-left:6px">+${due.length - 1} more</span>` : ''}
        </div>
        <div class="reminder-banner-sub">${escapeHTML(dueLabel)} (${escapeHTML(rec.nextDueDate)})</div>
      </div>
    </div>
    <div class="reminder-banner-actions">
      <button type="button" class="btn btn-primary btn-sm" id="rem-pay-btn">${rec.type === 'income' ? 'Log Income' : 'Pay Now'}</button>
      <button type="button" class="btn btn-secondary btn-sm" id="rem-snooze-btn">Later</button>
    </div>
  `;

  banner.querySelector('#rem-pay-btn').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      const { transaction, warnings } = await store.payRecurringNow(rec.id);
      if (warnings.length > 0) {
        const w = warnings[0];
        showToast(`Logged! Budget alert: ${w.label} at ${w.percent}%`, { variant: w.level === 'danger' ? 'danger' : 'warn' });
      } else {
        const msg = store.settings.privacyMode
          ? `Logged ${rec.title}`
          : `Logged ${rec.title} (${formatMinor(transaction.amount, transaction.currency)})`;
        showToast(msg);
      }
    } catch (err) {
      showToast(err.message || 'Could not log bill', { variant: 'danger' });
      btn.disabled = false;
    }
  });

  banner.querySelector('#rem-snooze-btn').addEventListener('click', async () => {
    await store.snoozeReminderToday(rec.id);
    showToast('Reminder snoozed until tomorrow');
  });

  // Never fire OS Web Notifications with bill details while locked; redact details when Privacy Mode is ON
  if (
    !isAppLocked() &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'granted' &&
    !notifiedSessionIds.has(`${rec.id}:${rec.nextDueDate}`)
  ) {
    notifiedSessionIds.add(`${rec.id}:${rec.nextDueDate}`);
    try {
      if (store.settings.privacyMode) {
        new Notification('Mizan Bill Reminder', {
          body: 'You have an upcoming bill reminder in Mizan.',
          icon: './assets/icon-192.png',
        });
      } else {
        new Notification(`Mizan Bill Reminder: ${rec.title}`, {
          body: `${dueLabel} — ${formatMinor(rec.amount, rec.currency)}`,
          icon: './assets/icon-192.png',
        });
      }
    } catch {
      // Ignore on browsers that require SW notification
    }
  }
}

export function startReminderWatcher() {
  renderReminderBanner();
  clearInterval(intervalHandle);
  intervalHandle = setInterval(async () => {
    if (isAppLocked()) return;
    await store.processAutoRecurring();
    renderReminderBanner();
  }, 60_000);

  document.addEventListener('visibilitychange', async () => {
    if (!document.hidden && !isAppLocked()) {
      await store.processAutoRecurring();
      renderReminderBanner();
    }
  });
}
