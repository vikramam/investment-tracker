/**
 * Formats a Date's LOCAL calendar date as 'YYYY-MM-DD'. Deliberately never
 * uses toISOString() here — that converts to UTC, which silently shifts the
 * date backward by a day for any timezone ahead of UTC (e.g. IST, SGT) once
 * local midnight crosses into the previous UTC day.
 */
function toLocalISODate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayISO(): string {
  return toLocalISODate(new Date());
}

export function fmtDate(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Given an ISO date, returns the same day-of-month one month later.
 * If the target month is shorter (e.g. deposit on the 31st, next month is
 * February), the date CLAMPS to the last day of that month rather than
 * rolling forward into the following month. This was an explicit default
 * called out during design — flag to the owner if the rollover behavior
 * should be reversed.
 */
export function nextMonthSameDay(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  const day = d.getDate();
  const firstOfNextMonth = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const lastDayOfNextMonth = new Date(
    firstOfNextMonth.getFullYear(),
    firstOfNextMonth.getMonth() + 1,
    0
  ).getDate();
  firstOfNextMonth.setDate(Math.min(day, lastDayOfNextMonth));
  return toLocalISODate(firstOfNextMonth);
}

/**
 * Adds (or subtracts, for negative n) whole calendar days to an ISO date,
 * correctly rolling over month/year boundaries. Local-date-safe like
 * nextMonthSameDay — never touches toISOString()/UTC.
 */
export function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return toLocalISODate(d);
}

/**
 * The member's shared monthly day (1-31) falling in a given year/month
 * (month is 0-based). Clamps to the last day of short months, so a day of 31
 * lands on 28/29/30 in months that don't have 31 days.
 */
function sharedDayIn(year: number, month: number, day: number): string {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return toLocalISODate(new Date(year, month, Math.min(day, lastDay)));
}

/** The first shared day strictly after `iso`. */
export function nextSharedDateAfter(iso: string, day: number): string {
  const d = new Date(iso + 'T00:00:00');
  const thisMonth = sharedDayIn(d.getFullYear(), d.getMonth(), day);
  if (thisMonth > iso) return thisMonth;
  return sharedDayIn(d.getFullYear(), d.getMonth() + 1, day);
}

/** The first shared day on or after `iso`. */
export function firstSharedDateOnOrAfter(iso: string, day: number): string {
  const d = new Date(iso + 'T00:00:00');
  const thisMonth = sharedDayIn(d.getFullYear(), d.getMonth(), day);
  return thisMonth >= iso ? thisMonth : nextSharedDateAfter(iso, day);
}

/** True when `iso` is exactly this member's shared day in its month. */
export function isSharedDay(iso: string, day: number): boolean {
  const d = new Date(iso + 'T00:00:00');
  return sharedDayIn(d.getFullYear(), d.getMonth(), day) === iso;
}

/** Parses a 1-31 day-of-month typed into a form field, or null if invalid. */
export function parseInterestDay(raw: string): number | null {
  const n = Number(raw.trim());
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
}

/** "1st", "2nd", "3rd", "4th", ... "21st" etc. */
export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** Last day of the current local calendar month, as an ISO date string. */
export function endOfMonthISO(): string {
  const now = new Date();
  return toLocalISODate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
}

/** Formats a month count as "X yr Y mo" for the Analytics break-even estimate. */
export function fmtYearsMonths(months: number | null): string | null {
  if (months === null || months === undefined) return null;
  const years = Math.floor(months / 12);
  const remMonths = months % 12;
  if (years === 0) return `${remMonths} month${remMonths === 1 ? '' : 's'}`;
  if (remMonths === 0) return `${years} year${years === 1 ? '' : 's'}`;
  return `${years} yr${years === 1 ? '' : 's'} ${remMonths} mo`;
}
