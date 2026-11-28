import { useMemo, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  IconButton,
  Paper,
  Skeleton,
  TextField,
  Typography
} from '@mui/material';
import { useNavigate, useParams } from 'react-router-dom';
import { useFamilyData } from '@/data/useFamilyData';
import { breakEvenStats, firstInterestDate, outstanding, previewNextPayout } from '@/lib/ledger';
import { fmtMoney, formatAmountInput, rupeesToPaise, sanitizeAmountInput } from '@/lib/money';
import { fmtDate, isSharedDay, ordinal, parseInterestDay, todayISO } from '@/lib/dates';
import { AMBER_GRADIENT, GREEN, monoSx } from '@/theme';
import { Icon } from '@/icons/Icon';
import { EmptyState } from '@/components/EmptyState';
import { BottomSheet } from '@/components/BottomSheet';
import { CollectorPicker } from '@/components/CollectorPicker';
import { StatRowSkeleton, RowCardsSkeleton } from '@/components/skeletons';
import type { DepositWithHistory, MemberWithDeposits } from '@/types';

type Tab = 'deposits' | 'interest' | 'withdrawals';

export function MemberDetail() {
  const { memberId } = useParams();
  const navigate = useNavigate();
  const { members, loading, addDeposit, setInterestDay, withdrawDeposits, deleteDeposit } = useFamilyData();
  const member = members.find((m) => m.id === memberId);

  const [tab, setTab] = useState<Tab>('deposits');
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [depositAmount, setDepositAmount] = useState('');
  const [depositDate, setDepositDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);

  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawCollector, setWithdrawCollector] = useState<string | null>(null);

  const [dayEditOpen, setDayEditOpen] = useState(false);
  const [dayInput, setDayInput] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<DepositWithHistory | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  const stats = useMemo(() => (member ? breakEvenStats(member.deposits) : null), [member]);
  const sortedDeposits = useMemo(
    () => (member ? [...member.deposits].sort((a, b) => b.deposit_date.localeCompare(a.deposit_date)) : []),
    [member]
  );

  if (loading) {
    return (
      <Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 2 }}>
          <IconButton onClick={() => navigate('/family')} size="small">
            <Icon name="chevronLeft" />
          </IconButton>
          <Skeleton variant="text" width={120} height={24} />
        </Box>
        <StatRowSkeleton />
        <RowCardsSkeleton rows={3} />
      </Box>
    );
  }

  if (!member || !stats) {
    return <EmptyState title="Member not found" subtitle="They may have been removed" />;
  }

  const today = todayISO();
  const interestDay = member.interest_day;
  const dayConfigured = interestDay !== null;
  const isWithdrawDay = interestDay !== null && isSharedDay(today, interestDay);
  const activeDeposits = member.deposits.filter((d) => outstanding(d) > 0);
  const principalToWithdraw = activeDeposits.reduce((s, d) => s + outstanding(d), 0);
  const interestDueToday = member.deposits
    .flatMap((d) => d.payouts)
    .filter((p) => p.status === 'pending' && p.due_date === today)
    .reduce((s, p) => s + p.amount, 0);

  function openDayEdit() {
    setDayInput(interestDay !== null ? String(interestDay) : '');
    setDayEditOpen(true);
  }

  async function submitInterestDay() {
    const day = parseInterestDay(dayInput);
    if (day === null) return;
    setSaving(true);
    try {
      await setInterestDay(
        member!.id,
        day,
        member!.deposits.map((d) => d.id)
      );
      setDayEditOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function submitDeposit() {
    const paise = rupeesToPaise(depositAmount);
    if (paise <= 0 || interestDay === null) return;
    setSaving(true);
    try {
      await addDeposit(member!.id, paise, depositDate);
      setDepositAmount('');
      setDepositDate(todayISO());
      setAddSheetOpen(false);
    } finally {
      setSaving(false);
    }
  }

  /**
   * Withdraws the full outstanding principal of every active deposit this
   * member has, all dated today. Only offered on the member's shared day.
   */
  async function submitWithdrawAll() {
    if (!withdrawCollector || !isWithdrawDay) return;
    const rows = activeDeposits.map((d) => ({ depositId: d.id, amount: outstanding(d) }));
    if (rows.length === 0) return;
    setSaving(true);
    try {
      await withdrawDeposits(rows, withdrawCollector);
      setWithdrawCollector(null);
      setWithdrawOpen(false);
    } finally {
      setSaving(false);
    }
  }

  function closeDeleteSheet() {
    setDeleteTarget(null);
    setDeleteConfirmText('');
  }

  async function submitDeleteDeposit() {
    if (!deleteTarget || deleteConfirmText.trim().toLowerCase() !== 'delete') return;
    setDeleting(true);
    try {
      await deleteDeposit(deleteTarget.id);
      closeDeleteSheet();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 2 }}>
        <IconButton onClick={() => navigate('/family')} size="small">
          <Icon name="chevronLeft" />
        </IconButton>
        <Typography variant="h5" fontSize={22}>
          {member.name}
        </Typography>
      </Box>

      <Paper
        sx={{ p: 2, borderRadius: 1, mb: 2, display: 'flex', flexWrap: 'wrap', gap: 1.75, rowGap: 1.5 }}
      >
        <Stat label="Invested" value={fmtMoney(stats.invested)} />
        <Stat label="Interest paid" value={fmtMoney(stats.interestPaid)} />
        <Stat label="Withdrawn" value={fmtMoney(stats.withdrawn)} />
      </Paper>

      {dayConfigured ? (
        <Paper
          sx={{ p: 1.75, borderRadius: 1, mb: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}
        >
          <Box>
            <Typography fontSize={11} color="text.secondary">
              Collection &amp; withdrawal day
            </Typography>
            <Typography fontSize={14} fontWeight={600} mt={0.25}>
              {ordinal(interestDay!)} of every month
            </Typography>
          </Box>
          <Button size="small" onClick={openDayEdit} sx={{ fontSize: 12 }}>
            Change
          </Button>
        </Paper>
      ) : (
        <Paper
          sx={{ p: 1.75, borderRadius: 1, mb: 2, border: '1px solid', borderColor: 'rgba(201,122,43,0.35)' }}
        >
          <Typography fontSize={13.5} fontWeight={600}>
            Collection day not set
          </Typography>
          <Typography fontSize={12} color="text.secondary" mt={0.5} mb={1.25}>
            Set a day to start this member&apos;s interest and withdrawals. Deposits can be added once it&apos;s set.
          </Typography>
          <Button fullWidth variant="contained" onClick={openDayEdit}>
            Set collection day
          </Button>
        </Paper>
      )}

      <Button
        fullWidth
        variant="contained"
        startIcon={<Icon name="plus" fontSize="small" />}
        onClick={() => setAddSheetOpen(true)}
        disabled={!dayConfigured}
        sx={{ mb: activeDeposits.length > 0 ? 1.25 : 2 }}
      >
        Add deposit
      </Button>

      {activeDeposits.length > 0 && (
        <>
          <Button
            fullWidth
            variant="outlined"
            startIcon={<Icon name="withdraw" fontSize="small" />}
            onClick={() => setWithdrawOpen(true)}
            disabled={!isWithdrawDay}
            sx={{ mb: 0.75, borderColor: 'divider', color: 'text.primary' }}
          >
            Withdraw principal
          </Button>
          <Typography fontSize={11.5} color="text.secondary" textAlign="center" mb={2}>
            {isWithdrawDay
              ? 'Today is the withdrawal day'
              : `Withdrawals open on the ${ordinal(interestDay ?? 0)} of every month`}
          </Typography>
        </>
      )}

      <Box
        sx={{
          display: 'flex',
          gap: 1,
          mb: 1.75,
          overflowX: 'auto',
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' }
        }}
      >
        <TabChip label="Deposits" active={tab === 'deposits'} onClick={() => setTab('deposits')} />
        <TabChip
          label="Interest collected"
          active={tab === 'interest'}
          onClick={() => setTab('interest')}
        />
        <TabChip
          label="Principal withdrawn"
          active={tab === 'withdrawals'}
          onClick={() => setTab('withdrawals')}
        />
      </Box>

      {tab === 'deposits' &&
        (sortedDeposits.length === 0 ? (
          <EmptyState title="No deposits yet" subtitle="Add their first deposit above" />
        ) : (
          sortedDeposits.map((d) => (
            <DepositCard
              key={d.id}
              deposit={d}
              interestDay={interestDay}
              onDelete={() => setDeleteTarget(d)}
            />
          ))
        ))}

      {tab === 'interest' && <InterestTab member={member} allMembers={members} />}
      {tab === 'withdrawals' && <WithdrawalsTab member={member} allMembers={members} />}

      <BottomSheet open={addSheetOpen} onClose={() => setAddSheetOpen(false)} title="Add deposit">
        <TextField
          fullWidth
          label="Amount (Rs.)"
          inputMode="decimal"
          value={formatAmountInput(depositAmount)}
          onChange={(e) => setDepositAmount(sanitizeAmountInput(e.target.value))}
          sx={{ mb: 1.5 }}
        />
        <TextField
          fullWidth
          label="Deposit date"
          type="date"
          value={depositDate}
          onChange={(e) => setDepositDate(e.target.value)}
          InputLabelProps={{ shrink: true }}
          sx={{ mb: depositDate && interestDay !== null ? 1 : 2 }}
        />
        {depositDate && interestDay !== null && (
          <Typography fontSize={12} color="text.secondary" mb={2}>
            First interest on {fmtDate(firstInterestDate(depositDate, interestDay))}, then every{' '}
            {ordinal(interestDay)} of the month.
          </Typography>
        )}
        <Button fullWidth variant="contained" onClick={submitDeposit} disabled={saving}>
          {saving ? 'Saving…' : 'Save deposit'}
        </Button>
      </BottomSheet>

      <BottomSheet open={withdrawOpen} onClose={() => setWithdrawOpen(false)} title="Withdraw principal">
        <Typography fontSize={12.5} color="text.secondary" mb={1.5}>
          Withdraws the full balance of all {activeDeposits.length} active deposit
          {activeDeposits.length === 1 ? '' : 's'}, dated today. This closes them.
        </Typography>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.75 }}>
          <Typography fontSize={13.5} color="text.secondary">
            Principal
          </Typography>
          <Typography sx={monoSx} fontSize={15} fontWeight={600}>
            {fmtMoney(principalToWithdraw)}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.75 }}>
          <Typography fontSize={13.5} color="text.secondary">
            Interest due today
          </Typography>
          <Typography sx={monoSx} fontSize={15} fontWeight={600}>
            {fmtMoney(interestDueToday)}
          </Typography>
        </Box>
        <Typography fontSize={11.5} color="text.secondary" mb={1.75}>
          Interest is collected separately from the Collect tab. It is not affected by this withdrawal.
        </Typography>
        <CollectorPicker members={members} value={withdrawCollector} onChange={setWithdrawCollector} />
        <Button
          fullWidth
          variant="contained"
          onClick={submitWithdrawAll}
          disabled={saving || !withdrawCollector || !isWithdrawDay}
        >
          {saving ? 'Saving…' : 'Confirm withdrawal'}
        </Button>
      </BottomSheet>

      <BottomSheet open={dayEditOpen} onClose={() => setDayEditOpen(false)} title="Collection day">
        <Typography fontSize={12.5} color="text.secondary" mb={1.5}>
          All of {member.name}&apos;s deposits pay interest on this day each month, and principal can be
          withdrawn only on this day. Interest already collected is kept. Unpaid interest not yet due is
          recalculated for the new day.
        </Typography>
        <TextField
          fullWidth
          label="Day of month (1–31)"
          inputMode="numeric"
          value={dayInput}
          onChange={(e) => setDayInput(e.target.value.replace(/\D/g, '').slice(0, 2))}
          error={dayInput !== '' && parseInterestDay(dayInput) === null}
          sx={{ mb: 2 }}
        />
        <Button
          fullWidth
          variant="contained"
          onClick={submitInterestDay}
          disabled={saving || parseInterestDay(dayInput) === null}
        >
          {saving ? 'Saving…' : 'Save day'}
        </Button>
      </BottomSheet>

      <BottomSheet open={!!deleteTarget} onClose={closeDeleteSheet} title="Delete deposit">
        {deleteTarget && (
          <>
            <Typography fontSize={12.5} color="text.secondary" mb={1.5}>
              This permanently deletes this deposit of {fmtMoney(deleteTarget.principal_amount)} (deposited{' '}
              {fmtDate(deleteTarget.deposit_date)}) along with every withdrawal and interest payout —
              collected or pending — recorded against it. This cannot be undone.
            </Typography>
            <TextField
              fullWidth
              label='Type "delete" to confirm'
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              sx={{ mb: 2 }}
              autoFocus
            />
            <Button
              fullWidth
              variant="contained"
              color="error"
              onClick={submitDeleteDeposit}
              disabled={deleting || deleteConfirmText.trim().toLowerCase() !== 'delete'}
            >
              {deleting ? 'Deleting…' : 'Delete deposit'}
            </Button>
          </>
        )}
      </BottomSheet>
    </Box>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ minWidth: 100, flex: '1 1 auto' }}>
      <Typography fontSize={11} color="text.secondary">
        {label}
      </Typography>
      <Typography sx={monoSx} fontSize={17} fontWeight={600} mt={0.25}>
        {value}
      </Typography>
    </Box>
  );
}

function TabChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <Chip
      label={label}
      onClick={onClick}
      sx={{
        bgcolor: active ? 'rgba(201,122,43,0.12)' : 'background.paper',
        color: active ? 'primary.main' : 'text.primary',
        border: '1px solid',
        borderColor: active ? 'rgba(201,122,43,0.4)' : 'divider',
        flexShrink: 0
      }}
    />
  );
}

function DepositCard({
  deposit,
  interestDay,
  onDelete
}: {
  deposit: DepositWithHistory;
  interestDay: number | null;
  onDelete: () => void;
}) {
  const out = outstanding(deposit);
  const isActive = out > 0;
  const nextDue = deposit.payouts.find((p) => p.status === 'pending');
  const preview = !nextDue && isActive ? previewNextPayout(deposit, interestDay) : null;

  return (
    <Paper sx={{ p: 2, borderRadius: 1, mb: 1.25 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Box>
          <Typography sx={monoSx} fontSize={19} fontWeight={600}>
            {fmtMoney(out)}
          </Typography>
          <Typography fontSize={11.5} color="text.secondary" mt={0.375}>
            Deposited {fmtDate(deposit.deposit_date)}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Chip
            label={isActive ? 'Active' : 'Closed'}
            size="small"
            sx={{
              bgcolor: isActive ? 'rgba(95,177,88,0.12)' : 'transparent',
              color: isActive ? GREEN : 'text.secondary',
              fontWeight: 700,
              fontSize: 10.5
            }}
          />
          <IconButton onClick={onDelete} size="small" sx={{ color: 'error.main' }} aria-label="Delete deposit">
            <Icon name="trash" fontSize="small" />
          </IconButton>
        </Box>
      </Box>

      {(nextDue || preview) && (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            mt: 1.25,
            pt: 1.25,
            borderTop: '1px solid',
            borderColor: 'divider'
          }}
        >
          <Icon name="calendar" sx={{ fontSize: 13, color: 'text.secondary' }} />
          <Typography fontSize={11.5} color="text.secondary">
            {nextDue ? (
              <>
                Next due {fmtDate(nextDue.due_date)} &middot; {fmtMoney(nextDue.amount)}
              </>
            ) : (
              <>
                Next payout {fmtDate(preview!.due_date)} &middot; {fmtMoney(preview!.amount)} &middot; not
                due yet
              </>
            )}
          </Typography>
        </Box>
      )}

    </Paper>
  );
}

function InterestTab({ member, allMembers }: { member: MemberWithDeposits; allMembers: MemberWithDeposits[] }) {
  const rows = member.deposits
    .flatMap((d) => d.payouts.filter((p) => p.status === 'collected').map((p) => ({ dep: d, ...p })))
    .sort((a, b) => (b.collected_date ?? '').localeCompare(a.collected_date ?? ''));

  if (rows.length === 0) {
    return <EmptyState title="No interest collected yet" subtitle="Collected payouts will show up here" />;
  }

  // System-generated collections (the "Mark Interest Collected Till Date"
  // bulk backfill) leave collected_by null — there's no individual
  // collector to attribute, so show a plain "-" rather than a name.
  function collectorName(id: string | null) {
    if (!id) return '-';
    return allMembers.find((m) => m.id === id)?.name ?? '-';
  }

  return (
    <>
      {rows.map((p) => (
        <Paper
          key={p.id}
          sx={{ p: 1.75, borderRadius: 1, mb: 1.25, display: 'flex', justifyContent: 'space-between' }}
        >
          <Box>
            <Typography fontSize={13} fontWeight={600}>
              Collected {fmtDate(p.collected_date!)}
            </Typography>
            <Typography fontSize={11.5} color="text.secondary" mt={0.25}>
              Due {fmtDate(p.due_date)} &middot; collected by {collectorName(p.collected_by)}
            </Typography>
          </Box>
          <Typography sx={monoSx} fontSize={13.5} fontWeight={600}>
            {fmtMoney(p.amount)}
          </Typography>
        </Paper>
      ))}
    </>
  );
}

function WithdrawalsTab({
  member,
  allMembers
}: {
  member: MemberWithDeposits;
  allMembers: MemberWithDeposits[];
}) {
  const rows = member.deposits
    .flatMap((d) => d.withdrawals.map((w) => ({ dep: d, ...w })))
    .sort((a, b) => b.withdrawal_date.localeCompare(a.withdrawal_date));

  if (rows.length === 0) {
    return (
      <EmptyState title="No principal withdrawn yet" subtitle="Withdrawals against a deposit will show up here" />
    );
  }

  function collectorName(id: string) {
    return allMembers.find((m) => m.id === id)?.name ?? '—';
  }

  return (
    <>
      {rows.map((w) => (
        <Paper
          key={w.id}
          sx={{ p: 1.75, borderRadius: 1, mb: 1.25, display: 'flex', justifyContent: 'space-between' }}
        >
          <Box>
            <Typography fontSize={13} fontWeight={600}>
              Withdrawn {fmtDate(w.withdrawal_date)}
            </Typography>
            <Typography fontSize={11.5} color="text.secondary" mt={0.25}>
              From deposit of {fmtMoney(w.dep.principal_amount)} &middot; by {collectorName(w.collected_by)}
            </Typography>
          </Box>
          <Typography sx={monoSx} fontSize={13.5} fontWeight={600}>
            {fmtMoney(w.amount)}
          </Typography>
        </Paper>
      ))}
    </>
  );
}
