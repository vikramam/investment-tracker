import type { DepositWithHistory, MemberWithDeposits, PendingPayoutRow } from '@/types';
import {
  firstSharedDateOnOrAfter,
  nextMonthSameDay,
  nextSharedDateAfter,
  todayISO
} from './dates';

/** Current outstanding principal for a deposit (principal minus all withdrawals so far). */
export function outstanding(deposit: DepositWithHistory): number {
  const withdrawn = deposit.withdrawals.reduce((sum, w) => sum + w.amount, 0);
  return deposit.principal_amount - withdrawn;
}

/**
 * Outstanding principal AS OF a payout's due date — only counts withdrawals
 * dated STRICTLY BEFORE that date. A withdrawal made on the due date itself
 * (a member's withdrawal day is always one of their shared interest days) does
 * not reduce that day's interest, so the full balance still earns that cycle.
 * Used when generating a payout row so later withdrawals never retroactively
 * shrink interest already earned.
 */
export function outstandingAsOf(deposit: DepositWithHistory, asOfDate: string): number {
  const withdrawnBefore = deposit.withdrawals
    .filter((w) => w.withdrawal_date < asOfDate)
    .reduce((sum, w) => sum + w.amount, 0);
  return deposit.principal_amount - withdrawnBefore;
}

/** Every pending payout across every member, sorted soonest-due first. */
export function allPendingPayouts(members: MemberWithDeposits[]): PendingPayoutRow[] {
  const rows: PendingPayoutRow[] = [];
  members.forEach((m) => {
    m.deposits.forEach((d) => {
      d.payouts.forEach((p) => {
        if (p.status === 'pending') {
          rows.push({ ...p, memberId: m.id, memberName: m.name });
        }
      });
    });
  });
  rows.sort((a, b) => a.due_date.localeCompare(b.due_date));
  return rows;
}

/** Every deposit's next not-yet-due payout preview across every member,
 * sorted soonest-due first. Shared by Collections' "Upcoming" tab and the
 * Dashboard's next-collection summary so both agree on what's upcoming. */
export function allUpcomingPreviews(
  members: MemberWithDeposits[]
): { depositId: string; memberId: string; memberName: string; due_date: string; amount: number }[] {
  const rows: {
    depositId: string;
    memberId: string;
    memberName: string;
    due_date: string;
    amount: number;
  }[] = [];
  members.forEach((m) => {
    m.deposits.forEach((d) => {
      const preview = previewNextPayout(d, m.interest_day);
      if (preview) rows.push({ depositId: d.id, memberId: m.id, memberName: m.name, ...preview });
    });
  });
  rows.sort((a, b) => a.due_date.localeCompare(b.due_date));
  return rows;
}

export type BreakEvenStats = {
  invested: number;
  withdrawn: number;
  interestPaid: number;
  recovered: number;
  pending: number;
  monthlyIncome: number;
  achieved: boolean;
  months: number | null;
};

/**
 * Break-even math for Analytics: how much of the original invested amount
 * has been recovered so far (withdrawn principal + interest collected), how
 * much is left, and — assuming today's outstanding balances stay level — how
 * many months until the remaining gap is closed by interest alone.
 *
 * This is a snapshot estimate, not a prediction: if more principal gets
 * withdrawn later, the real time-to-break-even will stretch out, since less
 * capital keeps earning. We deliberately don't try to model future
 * withdrawal behavior.
 */
export function breakEvenStats(deposits: DepositWithHistory[]): BreakEvenStats {
  let invested = 0;
  let withdrawn = 0;
  let interestPaid = 0;
  let monthlyIncome = 0;

  deposits.forEach((d) => {
    invested += d.principal_amount;
    withdrawn += d.withdrawals.reduce((s, w) => s + w.amount, 0);
    interestPaid += d.payouts
      .filter((p) => p.status === 'collected')
      .reduce((s, p) => s + p.amount, 0);
    const out = outstanding(d);
    if (out > 0) monthlyIncome += Math.round(out * d.interest_rate);
  });

  const recovered = withdrawn + interestPaid;
  const pending = Math.max(0, invested - recovered);
  const achieved = invested > 0 && pending <= 0;
  const months = !achieved && monthlyIncome > 0 ? Math.ceil(pending / monthlyIncome) : null;

  return { invested, withdrawn, interestPaid, recovered, pending, monthlyIncome, achieved, months };
}

/**
 * The first interest due date for a deposit: the member's shared day, but
 * only once a full month has elapsed since the deposit. E.g. with a shared
 * day of the 5th, a deposit on 20 Jan first pays on 5 Mar (20 Feb is the
 * earliest full-month mark, and the next 5th after it is 5 Mar). A deposit
 * on 5 May with a shared day of the 5th first pays on 5 Jun.
 */
export function firstInterestDate(depositDate: string, interestDay: number): string {
  return firstSharedDateOnOrAfter(nextMonthSameDay(depositDate), interestDay);
}

/**
 * The due date the next generated payout should have: the first interest
 * date, or — if the deposit already has payout rows — the shared day right
 * after the latest one. Payout rows are only ever created in order, so this
 * can never produce a duplicate or skip a cycle.
 */
function nextCandidateDue(deposit: DepositWithHistory, interestDay: number): string {
  const first = firstInterestDate(deposit.deposit_date, interestDay);
  const latestExisting = deposit.payouts.reduce((max, p) => (p.due_date > max ? p.due_date : max), '');
  if (!latestExisting) return first;
  const afterLatest = nextSharedDateAfter(latestExisting, interestDay);
  return afterLatest > first ? afterLatest : first;
}

/**
 * For one deposit, figures out every shared-day cycle that's come due but
 * doesn't have a payout row yet, and returns the rows that need inserting.
 * Each amount is snapshotted using the outstanding principal AS OF that
 * due date (see outstandingAsOf) — never rewritten once created.
 *
 * Returns nothing if the member has no collection day set yet, or the
 * deposit is closed.
 *
 * Pure function — no Supabase calls here, so it's trivially unit-testable.
 * The caller (useFamilyData) is responsible for actually inserting the
 * returned rows and refetching.
 */
export function computeMissingPayouts(
  deposit: DepositWithHistory,
  interestDay: number | null
): { deposit_id: string; due_date: string; amount: number }[] {
  const today = todayISO();
  const missing: { deposit_id: string; due_date: string; amount: number }[] = [];

  if (deposit.status === 'closed' || interestDay == null) return missing;

  let dueDate = nextCandidateDue(deposit, interestDay);

  // Guard against a runaway loop if data is somehow corrupted.
  let iterations = 0;
  while (dueDate <= today && iterations < 240) {
    const outAsOfDue = outstandingAsOf(deposit, dueDate);
    if (outAsOfDue <= 0) break; // fully withdrawn before this cycle — stop generating

    missing.push({
      deposit_id: deposit.id,
      due_date: dueDate,
      amount: Math.round(outAsOfDue * deposit.interest_rate)
    });

    dueDate = nextSharedDateAfter(dueDate, interestDay);
    iterations += 1;
  }

  return missing;
}

/**
 * For one active deposit, previews the NEXT payout cycle that hasn't come
 * due yet. This is a preview only and is never persisted: an amount is only
 * truly locked in once its cycle is actually due, so the amount shown here
 * is a best-current-estimate (today's outstanding principal times the rate)
 * that can still change if a withdrawal happens before the due date arrives.
 *
 * Returns null once the deposit has no outstanding principal left, if it's
 * closed, or if the member has no collection day set yet.
 */
export function previewNextPayout(
  deposit: DepositWithHistory,
  interestDay: number | null
): { due_date: string; amount: number } | null {
  if (deposit.status === 'closed' || interestDay == null) return null;

  const today = todayISO();
  let dueDate = nextCandidateDue(deposit, interestDay);

  // Skip past any cycle that's already due — computeMissingPayouts should
  // already have materialized it as a real row, but stay defensive in case
  // this is called before that runs.
  let iterations = 0;
  while (dueDate <= today && iterations < 240) {
    dueDate = nextSharedDateAfter(dueDate, interestDay);
    iterations += 1;
  }

  const outAsOfDue = outstandingAsOf(deposit, dueDate);
  if (outAsOfDue <= 0) return null;

  return { due_date: dueDate, amount: Math.round(outAsOfDue * deposit.interest_rate) };
}
