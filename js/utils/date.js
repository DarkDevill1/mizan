// Timezone-safe local calendar date utilities (YYYY-MM-DD & YYYY-MM).
// Avoids new Date("YYYY-MM-DD") UTC midnight traps.

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function nowTimeHHMM(now = new Date()) {
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

export function currentMonthISO(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
}

export function parseISODate(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

export function dateToISO(dt) {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

/**
 * Build a consistent local epoch timestamp for (YYYY-MM-DD, HH:MM) without Date.parse traps.
 * Preserves current seconds/ms when logging for today at the current minute so entries sort deterministically.
 */
export function makeLocalTimestamp(isoDate, timeHHMM = '12:00', now = new Date()) {
  const dt = parseISODate(isoDate);
  if (!dt) return now.getTime();
  const match = typeof timeHHMM === 'string' ? timeHHMM.match(/^(\d{1,2}):(\d{2})$/) : null;
  const hh = match ? Math.min(23, Number(match[1])) : 12;
  const mm = match ? Math.min(59, Number(match[2])) : 0;
  const isNowMinute = isoDate === todayISO(now) && hh === now.getHours() && mm === now.getMinutes();
  const ss = isNowMinute ? now.getSeconds() : 0;
  const ms = isNowMinute ? now.getMilliseconds() : 0;
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), hh, mm, ss, ms).getTime();
}

export function getMonthKey(isoDate) {
  return typeof isoDate === 'string' && /^\d{4}-\d{2}/.test(isoDate) ? isoDate.slice(0, 7) : currentMonthISO();
}

export function shiftMonth(monthISO, delta) {
  const [y, m] = monthISO.split('-').map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`;
}

export function daysInMonth(monthISO) {
  const [y, m] = monthISO.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function endOfMonthISO(monthISO) {
  return `${monthISO}-${pad2(daysInMonth(monthISO))}`;
}

export function addDaysISO(iso, days) {
  const dt = parseISODate(iso);
  if (!dt) return todayISO();
  dt.setDate(dt.getDate() + days);
  return dateToISO(dt);
}

/**
 * Advance a recurring schedule date cleanly, preserving month-end clamping AND anchorDay
 * (e.g., anchorDay=31: Jan 31 -> Feb 28 -> Mar 31 instead of permanently drifting to the 28th).
 */
export function advanceRecurrenceDate(iso, frequency, interval = 1, anchorDay = null) {
  const dt = parseISODate(iso);
  if (!dt) return todayISO();
  const step = Math.max(1, Number(interval) || 1);
  const desiredDay = Number.isInteger(anchorDay) && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : dt.getDate();

  if (frequency === 'daily') {
    dt.setDate(dt.getDate() + step);
    return dateToISO(dt);
  }
  if (frequency === 'weekly') {
    dt.setDate(dt.getDate() + 7 * step);
    return dateToISO(dt);
  }
  if (frequency === 'biweekly') {
    dt.setDate(dt.getDate() + 14 * step);
    return dateToISO(dt);
  }
  if (frequency === 'monthly') {
    const targetYear = dt.getFullYear();
    const targetMonthIndex = dt.getMonth() + step;
    const firstOfTarget = new Date(targetYear, targetMonthIndex, 1);
    const maxDay = new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth() + 1, 0).getDate();
    return dateToISO(new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth(), Math.min(desiredDay, maxDay)));
  }
  if (frequency === 'yearly') {
    const origMonth = dt.getMonth();
    const targetYear = dt.getFullYear() + step;
    const maxDay = new Date(targetYear, origMonth + 1, 0).getDate();
    return dateToISO(new Date(targetYear, origMonth, Math.min(desiredDay, maxDay)));
  }
  return addDaysISO(iso, 30);
}

export function diffDaysISO(fromISO, toISO) {
  const a = parseISODate(fromISO);
  const b = parseISODate(toISO);
  if (!a || !b) return 0;
  const msPerDay = 86_400_000;
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / msPerDay);
}

export function formatMonthLabel(monthISO) {
  const [y, m] = monthISO.split('-').map(Number);
  const dt = new Date(y, m - 1, 1);
  return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function formatShortMonth(monthISO) {
  const [y, m] = monthISO.split('-').map(Number);
  const dt = new Date(y, m - 1, 1);
  return dt.toLocaleDateString('en-US', { month: 'short' });
}

export function formatFriendlyDate(iso, today = todayISO()) {
  if (!iso) return '';
  if (iso === today) return 'Today';
  if (iso === addDaysISO(today, -1)) return 'Yesterday';
  if (iso === addDaysISO(today, 1)) return 'Tomorrow';
  const dt = parseISODate(iso);
  if (!dt) return iso;
  const sameYear = dt.getFullYear() === Number(today.slice(0, 4));
  return dt.toLocaleDateString('en-US', sameYear
    ? { weekday: 'short', month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' });
}

export function getRecentMonths(endMonthISO, count = 6) {
  const list = [];
  for (let i = count - 1; i >= 0; i--) {
    list.push(shiftMonth(endMonthISO, -i));
  }
  return list;
}
