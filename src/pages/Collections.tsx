import { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Box, Button, Chip, Paper, Typography } from '@mui/material';
import { useFamilyData } from '@/data/useFamilyData';
import { allPendingPayouts, allUpcomingPreviews } from '@/lib/ledger';
import { fmtMoney } from '@/lib/money';
import { fmtDate, todayISO } from '@/lib/dates';
import { monoSx } from '@/theme';
import { EmptyState } from '@/components/EmptyState';
import { BottomSheet } from '@/components/BottomSheet';
import { CollectorPicker } from '@/components/CollectorPicker';
import { RowCardsSkeleton } from '@/components/skeletons';
import { Icon } from '@/icons/Icon';

type Tab = 'ready' | 'upcoming' | 'withdrawals';

/** One row in either the "Ready to collect" or "Upcoming" list. Real,
 * already-due payouts have a real id you can call collectPayouts with;
 * upcoming previews use a synthetic id and are never collectible. */
type DueRow = {
  id: string;
  memberId: string;
  memberName: string;
  due_date: string;
  amount: number;
};

type MemberGroup = { memberId: string; name: string; items: DueRow[] };

type CollectTarget = { ids: string[]; memberName: string; amount: number; label: string };

function groupByMember(rows: DueRow[]): MemberGroup[] {
  const map = new Map<string, MemberGroup>();
  rows.forEach((p) => {
    if (!map.has(p.memberId)) map.set(p.memberId, { memberId: p.memberId, name: p.memberName, items: [] });
    map.get(p.memberId)!.items.push(p);
  });
  return [...map.values()];
}

export function Collections() {
  const { members, loading, collectPayouts } = useFamilyData();
  const location = useLocation();
  const initialTab = (location.state as { tab?: Tab } | null)?.tab ?? 'ready';
  const [tab, setTab] = useState<Tab>(initialTab);
  // Ready-to-collect groups start collapsed; this set holds the ones the
  // user has opened. Upcoming keeps the opposite default (expanded).
  const [expandedReady, setExpandedReady] = useState<Set<string>>(new Set());
  const [collapsedUpcoming, setCollapsedUpcoming] = useState<Set<string>>(new Set());
  const [collecting, setCollecting] = useState<CollectTarget | null>(null);
  const [collector, setCollector] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const readyGroups = useMemo(() => {
    const rows: DueRow[] = allPendingPayouts(members).map((p) => ({
      id: p.id,
      memberId: p.memberId,
      memberName: p.memberName,
      due_date: p.due_date,
      amount: p.amount
    }));
    rows.sort((a, b) => a.due_date.localeCompare(b.due_date));
    return groupByMember(rows);
  }, [members]);

  const upcomingGroups = useMemo(() => {
    const rows: DueRow[] = allUpcomingPreviews(members).map((p) => ({
      id: `preview-${p.depositId}`,
      memberId: p.memberId,
      memberName: p.memberName,
      due_date: p.due_date,
      amount: p.amount
    }));
    return groupByMember(rows);
  }, [members]);

  const withdrawalRows = useMemo(
    () =>
      members
        .flatMap((m) => m.deposits.flatMap((d) => d.withdrawals.map((w) => ({ memberName: m.name, ...w }))))
        .sort((a, b) => b.withdrawal_date.localeCompare(a.withdrawal_date)),
    [members]
  );

  function collectorName(id: string) {
    return members.find((m) => m.id === id)?.name ?? '—';
  }

  function toggleReady(memberId: string) {
    setExpandedReady((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  }

  function toggleUpcoming(memberId: string) {
    setCollapsedUpcoming((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  }

  async function submitCollect() {
    if (!collecting || !collector) return;
    setSaving(true);
    try {
      await collectPayouts(collecting.ids, collector);
      setCollecting(null);
      setCollector(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box>
      <Typography variant="h4" fontSize={28} mb={2}>
        Collections
      </Typography>

      <Box
        sx={{
          display: 'flex',
          gap: 1,
          mb: 2,
          overflowX: 'auto',
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' }
        }}
      >
        <TabChip label="Ready to collect" active={tab === 'ready'} onClick={() => setTab('ready')} />
        <TabChip label="Upcoming" active={tab === 'upcoming'} onClick={() => setTab('upcoming')} />
        <TabChip label="Withdrawals" active={tab === 'withdrawals'} onClick={() => setTab('withdrawals')} />
      </Box>

      {loading && <RowCardsSkeleton rows={3} />}

      {!loading && tab === 'ready' &&
        (readyGroups.length === 0 ? (
          <EmptyState title="All caught up" subtitle="No interest payments waiting to be collected" />
        ) : (
          readyGroups.map((g) => {
            const total = g.items.reduce((s, i) => s + i.amount, 0);
            const isCollapsed = !expandedReady.has(g.memberId);
            return (
              <Box key={g.memberId} sx={{ mb: 2 }}>
                <GroupHeader
                  name={g.name}
                  total={total}
                  collapsed={isCollapsed}
                  onToggle={() => toggleReady(g.memberId)}
                  onCollectAll={() =>
                    setCollecting({
                      ids: g.items.map((i) => i.id),
                      memberName: g.name,
                      amount: total,
                      label: `${g.items.length} payout${g.items.length === 1 ? '' : 's'}`
                    })
                  }
                />
                {!isCollapsed && (
                  <Paper sx={{ borderRadius: 1, overflow: 'hidden' }}>
                    {g.items.map((p, i) => (
                      <Box
                        key={p.id}
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          px: 1.75,
                          py: 1.5,
                          borderTop: i > 0 ? '1px solid' : 'none',
                          borderColor: 'divider'
                        }}
                      >
                        <Typography fontSize={13.5}>Due {fmtDate(p.due_date)}</Typography>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                          <Typography sx={monoSx} fontSize={14.5} fontWeight={600}>
                            {fmtMoney(p.amount)}
                          </Typography>
                          <Button
                            onClick={() =>
                              setCollecting({
                                ids: [p.id],
                                memberName: p.memberName,
                                amount: p.amount,
                                label: `Due ${fmtDate(p.due_date)}`
                              })
                            }
                            variant="contained"
                            size="small"
                            sx={{ fontSize: 12.5, px: 1.5 }}
                          >
                            Collect
                          </Button>
                        </Box>
                      </Box>
                    ))}
                  </Paper>
                )}
              </Box>
            );
          })
        ))}

      {!loading && tab === 'upcoming' &&
        (upcomingGroups.length === 0 ? (
          <EmptyState title="Nothing upcoming" subtitle="Active deposits with a future cycle will show up here" />
        ) : (
          upcomingGroups.map((g) => {
            const total = g.items.reduce((s, i) => s + i.amount, 0);
            const isCollapsed = collapsedUpcoming.has(g.memberId);
            return (
              <Box key={g.memberId} sx={{ mb: 2 }}>
                <GroupHeader
                  name={g.name}
                  total={total}
                  collapsed={isCollapsed}
                  onToggle={() => toggleUpcoming(g.memberId)}
                />
                {!isCollapsed && (
                  <Paper sx={{ borderRadius: 1, overflow: 'hidden' }}>
                    {g.items.map((p, i) => (
                      <Box
                        key={p.id}
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          px: 1.75,
                          py: 1.5,
                          borderTop: i > 0 ? '1px solid' : 'none',
                          borderColor: 'divider'
                        }}
                      >
                        <Box>
                          <Typography fontSize={13.5}>Next payout {fmtDate(p.due_date)}</Typography>
                          <Typography fontSize={11.5} color="text.secondary" mt={0.25}>
                            Not due yet
                          </Typography>
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                          <Typography sx={monoSx} fontSize={14.5} fontWeight={600}>
                            {fmtMoney(p.amount)}
                          </Typography>
                          <Button disabled variant="outlined" size="small" sx={{ fontSize: 12.5, px: 1.5 }}>
                            Collect
                          </Button>
                        </Box>
                      </Box>
                    ))}
                  </Paper>
                )}
              </Box>
            );
          })
        ))}

      {!loading && tab === 'withdrawals' &&
        (withdrawalRows.length === 0 ? (
          <EmptyState title="No withdrawals yet" subtitle="Principal withdrawals will show up here" />
        ) : (
          withdrawalRows.map((w) => (
            <Paper
              key={w.id}
              sx={{ p: 1.75, borderRadius: 1, mb: 1.25, display: 'flex', justifyContent: 'space-between' }}
            >
              <Box>
                <Typography fontSize={15} fontWeight={600}>
                  {w.memberName}
                </Typography>
                <Typography fontSize={12.5} color="text.secondary" mt={0.25}>
                  {fmtDate(w.withdrawal_date)} &middot; collected by {collectorName(w.collected_by)}
                </Typography>
              </Box>
              <Typography sx={monoSx} fontSize={15} fontWeight={600}>
                {fmtMoney(w.amount)}
              </Typography>
            </Paper>
          ))
        ))}

      <BottomSheet open={!!collecting} onClose={() => setCollecting(null)} title="Log collection">
        {collecting && (
          <>
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                px: 1.75,
                py: 1.5,
                bgcolor: 'background.default',
                borderRadius: 0.75,
                mb: 1.75
              }}
            >
              <Typography fontSize={14} color="text.secondary">
                {collecting.memberName} &middot; {collecting.label}
              </Typography>
              <Typography sx={monoSx} fontSize={17} fontWeight={600}>
                {fmtMoney(collecting.amount)}
              </Typography>
            </Box>
            <CollectorPicker members={members} value={collector} onChange={setCollector} />
            <Button fullWidth variant="contained" onClick={submitCollect} disabled={saving}>
              {saving ? 'Saving…' : 'Mark as collected'}
            </Button>
          </>
        )}
      </BottomSheet>
    </Box>
  );
}

function GroupHeader({
  name,
  total,
  collapsed,
  onToggle,
  onCollectAll
}: {
  name: string;
  total: number;
  collapsed: boolean;
  onToggle: () => void;
  onCollectAll?: () => void;
}) {
  return (
    <Box
      onClick={onToggle}
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        px: 0.25,
        py: 0.5,
        mb: collapsed ? 0 : 1,
        cursor: 'pointer'
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0, flex: 1 }}>
        <Icon
          name="chevronRight"
          fontSize="small"
          sx={{
            color: 'text.secondary',
            flexShrink: 0,
            transform: collapsed ? 'none' : 'rotate(90deg)',
            transition: 'transform 0.15s'
          }}
        />
        <Typography fontSize={15} fontWeight={700} noWrap sx={{ minWidth: 0 }}>
          {name}
        </Typography>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
        <Typography sx={{ ...monoSx, fontSize: 13.5, fontWeight: 600, color: 'text.secondary', whiteSpace: 'nowrap' }}>
          Total {fmtMoney(total)}
        </Typography>
        {onCollectAll && (
          <Button
            onClick={(e) => {
              e.stopPropagation();
              onCollectAll();
            }}
            variant="outlined"
            size="small"
            sx={{ fontSize: 12, px: 1.25, flexShrink: 0, whiteSpace: 'nowrap', minWidth: 'max-content' }}
          >
            Collect all
          </Button>
        )}
      </Box>
    </Box>
  );
}

function TabChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <Chip
      label={label}
      onClick={onClick}
      sx={{
        flexShrink: 0,
        bgcolor: active ? 'rgba(201,122,43,0.12)' : 'background.paper',
        color: active ? 'primary.main' : 'text.primary',
        border: '1px solid',
        borderColor: active ? 'rgba(201,122,43,0.4)' : 'divider'
      }}
    />
  );
}
