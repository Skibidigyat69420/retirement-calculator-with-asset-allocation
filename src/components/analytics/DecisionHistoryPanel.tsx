import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Download,
  MoreHorizontal,
  NotebookPen,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Badge, type BadgeTone } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Drawer } from '../ui/Drawer';
import { EmptyState } from '../ui/EmptyState';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { useCalculator } from '../../context/CalculatorContext';
import type { DecisionLogEntry } from '../../types';

const CATEGORY_TONE: Record<DecisionLogEntry['category'], BadgeTone> = {
  retirement: 'brass',
  allocation: 'accent',
  sip: 'positive',
  swp: 'info',
  goal: 'info',
  risk: 'warning',
  scenario: 'neutral',
};

const CATEGORY_OPTIONS: { value: string; label: string }[] = [
  { value: 'allocation', label: 'Asset Allocation' },
  { value: 'retirement', label: 'Retirement' },
  { value: 'sip', label: 'SIP / Cashflow' },
  { value: 'swp', label: 'SWP / Drawdown' },
  { value: 'goal', label: 'Goal Funding' },
  { value: 'risk', label: 'Risk Profile' },
  { value: 'scenario', label: 'Scenario / Stress Test' },
];

const AUTHOR_OPTIONS: { value: DecisionLogEntry['author']; label: string }[] = [
  { value: 'Advisor', label: 'Advisor' },
  { value: 'Client', label: 'Client' },
  { value: 'Automated System', label: 'Automated System' },
];

const todayIsoDate = (): string => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/** '15 SEP 2026' — the notebook's dated editorial record date. */
const notebookDate = (timestamp: string): string => {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    .format(date)
    .toUpperCase();
};

const notebookTime = (timestamp: string): string => {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).format(date);
};

export const DecisionHistoryPanel = () => {
  const { inputs, decisionHistory, revertDecision, deleteDecision, clearDecisionHistory, logDecision, showToast } = useCalculator();
  const clientName = inputs.client?.name?.trim() || 'Active household';

  const [addOpen, setAddOpen] = useState(false);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [revertTarget, setRevertTarget] = useState<DecisionLogEntry | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState(() => todayIsoDate());
  const [newAuthor, setNewAuthor] = useState<DecisionLogEntry['author']>('Advisor');
  const [newSummary, setNewSummary] = useState('');
  const [newCategory, setNewCategory] = useState<DecisionLogEntry['category']>('allocation');
  const [newRationale, setNewRationale] = useState('');
  const [newOldVal, setNewOldVal] = useState('');
  const [newNewVal, setNewNewVal] = useState('');

  const filteredDecisions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const fromMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
    const toMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;

    return decisionHistory.filter((entry) => {
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      const entryMs = new Date(entry.timestamp).getTime();
      if (fromMs !== null && !Number.isNaN(entryMs) && entryMs < fromMs) return false;
      if (toMs !== null && !Number.isNaN(entryMs) && entryMs > toMs) return false;
      if (query) {
        const haystack = `${entry.actionTitle} ${entry.summary} ${entry.rationale} ${entry.previousValue ?? ''} ${entry.newValue} ${entry.author} ${entry.dateFormatted}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [decisionHistory, searchQuery, categoryFilter, fromDate, toDate]);

  const hasActiveFilters = Boolean(searchQuery.trim() || categoryFilter !== 'all' || fromDate || toDate);

  const handleCreateDecision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      showToast('Please provide a decision title.', 'warning');
      return;
    }
    const today = todayIsoDate();
    const timestamp =
      !newDate || newDate === today
        ? new Date().toISOString()
        : new Date(`${newDate}T12:00:00`).toISOString();

    logDecision({
      category: newCategory,
      actionTitle: newTitle.trim(),
      summary: newSummary.trim() || newTitle.trim(),
      previousValue: newOldVal.trim(),
      newValue: newNewVal.trim(),
      rationale: newRationale.trim(),
      author: newAuthor,
      timestamp,
    });
    showToast('Decision recorded in audit trail.', 'success');
    setAddOpen(false);
    setNewTitle('');
    setNewDate(todayIsoDate());
    setNewAuthor('Advisor');
    setNewSummary('');
    setNewRationale('');
    setNewOldVal('');
    setNewNewVal('');
  };

  const handleExport = () => {
    const csvContent = [
      'Date,Category,Action,Summary,Previous,New,Rationale,Author',
      ...decisionHistory.map(
        (d) =>
          `"${d.dateFormatted}","${d.category}","${d.actionTitle}","${d.summary.replace(/"/g, '""')}","${d.previousValue || ''}","${d.newValue}","${d.rationale.replace(/"/g, '""')}","${d.author}"`,
      ),
    ].join('\n');

    const clientSlug = clientName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'household';
    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sound_thesis_decision_history_${clientSlug}_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Decision history exported to CSV.', 'success');
  };

  const handleRevert = () => {
    if (!revertTarget) return;
    revertDecision(revertTarget.id);
    showToast(`Reverted decision: ${revertTarget.actionTitle}`, 'info');
    setRevertTarget(null);
  };

  return (
    <div className="decision-history-panel space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5 flex-wrap">
          <h3 className="text-[15px] font-semibold tracking-tight text-ink">Investment notebook</h3>
          <span className="text-xs text-muted">· {clientName}</span>
          {decisionHistory.length > 0 && (
            <span className="font-mono text-[11px] tabular-nums text-faint">
              {hasActiveFilters
                ? `${filteredDecisions.length} of ${decisionHistory.length}`
                : `${decisionHistory.length} ${decisionHistory.length === 1 ? 'entry' : 'entries'}`}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleExport} disabled={decisionHistory.length === 0}>
            <Download size={13} strokeWidth={1.6} /> Export CSV
          </Button>
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus size={13} strokeWidth={1.6} /> Log decision
          </Button>
        </div>
      </div>

      {decisionHistory.length === 0 ? (
        <EmptyState
          title="No decisions recorded yet."
          description="Plan updates, allocation changes, and scenario approvals you log will appear here as a dated, reversible record of the advisory reasoning."
          icon={NotebookPen}
          action={
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus size={13} strokeWidth={1.6} /> Log first decision
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {/* Search & Date Filter Bar */}
          <div className="decision-history-panel__filters rounded-lg border border-border bg-surface p-3 flex flex-wrap items-end gap-3">
            <label className="flex-1 min-w-[200px] space-y-1">
              <span className="block text-[11px] font-medium text-muted">Search log</span>
              <div className="relative">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" aria-hidden="true" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Title, rationale, value…"
                  className="w-full pl-8 pr-3 py-1.5 bg-raised border border-border rounded-md text-xs text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                />
              </div>
            </label>
            <label className="w-40 space-y-1">
              <span className="block text-[11px] font-medium text-muted">Category</span>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-raised border border-border rounded-md text-xs text-ink focus:border-accent focus:outline-none"
              >
                <option value="all">All categories</option>
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </label>
            <label className="w-36 space-y-1">
              <span className="block text-[11px] font-medium text-muted">From date</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-raised border border-border rounded-md text-xs text-ink font-mono focus:border-accent focus:outline-none"
              />
            </label>
            <label className="w-36 space-y-1">
              <span className="block text-[11px] font-medium text-muted">To date</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-raised border border-border rounded-md text-xs text-ink font-mono focus:border-accent focus:outline-none"
              />
            </label>
            {hasActiveFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setCategoryFilter('all');
                  setFromDate('');
                  setToDate('');
                }}
              >
                <X size={12} /> Reset
              </Button>
            )}
          </div>

          {filteredDecisions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-raised px-5 py-8 text-center">
              <p className="text-sm font-medium text-ink">No matching decisions found</p>
              <p className="mt-1 text-xs text-muted">Try adjusting your date range, category, or search term.</p>
            </div>
          ) : (
            <div className="decision-history-panel__entries rounded-lg border border-border bg-raised shadow-card">
              <ol className="divide-y divide-border">
                {filteredDecisions.map((entry) => (
                  <li key={entry.id} className="decision-history-panel__entry relative px-5 md:px-6 py-5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        {/* Date label + category */}
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted font-mono">
                            <Calendar size={12} className="text-faint" aria-hidden="true" />
                            <span>{notebookDate(entry.timestamp) || entry.dateFormatted}</span>
                            {notebookTime(entry.timestamp) && (
                              <span className="text-faint">· {notebookTime(entry.timestamp)}</span>
                            )}
                          </span>
                          <Badge tone={CATEGORY_TONE[entry.category]}>{entry.category}</Badge>
                          <span className="text-[11px] text-faint">by {entry.author}</span>
                          {entry.reverted && (
                            <Badge tone="neutral">Reverted</Badge>
                          )}
                        </div>

                        {/* The change */}
                        <h4 className="mt-2 text-sm font-semibold tracking-tight text-ink">{entry.actionTitle}</h4>

                        {(entry.previousValue || entry.newValue) && (
                          <p className="mt-1 font-mono text-[13px] tabular-nums flex items-center gap-2 flex-wrap">
                            {entry.previousValue && (
                              <span className="text-faint line-through decoration-border-strong">{entry.previousValue}</span>
                            )}
                            {entry.previousValue && <ArrowRight size={12} strokeWidth={1.6} className="text-faint" aria-hidden="true" />}
                            {entry.newValue ? (
                              <span className="text-ink font-medium">{entry.newValue}</span>
                            ) : (
                              entry.previousValue && <span className="text-faint">—</span>
                            )}
                          </p>
                        )}

                        {/* Impact line */}
                        {entry.summary && entry.summary !== entry.actionTitle && (
                          <p className="mt-2 text-xs text-accent-strong font-medium">{entry.summary}</p>
                        )}

                        {/* Reason */}
                        {entry.rationale && (
                          <p className="mt-2 text-xs text-muted leading-relaxed max-w-prose text-pretty">
                            {entry.rationale}
                          </p>
                        )}
                      </div>

                      {/* Entry actions */}
                      <div className="relative shrink-0">
                        <button
                          type="button"
                          aria-label={`Options for decision: ${entry.actionTitle}`}
                          aria-expanded={menuOpenId === entry.id}
                          onClick={() => setMenuOpenId(menuOpenId === entry.id ? null : entry.id)}
                          className="p-1.5 rounded-md text-faint hover:text-ink hover:bg-sunken transition-colors cursor-pointer"
                        >
                          <MoreHorizontal size={15} strokeWidth={1.6} />
                        </button>
                        {menuOpenId === entry.id && (
                          <>
                            <button
                              type="button"
                              aria-label="Close menu"
                              className="fixed inset-0 z-10 cursor-default"
                              onClick={() => setMenuOpenId(null)}
                            />
                            <div className="absolute right-0 z-20 mt-1 w-44 rounded-md border border-border bg-raised shadow-popover py-1">
                              {entry.revertPatch && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuOpenId(null);
                                    setRevertTarget(entry);
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-ink-soft hover:bg-sunken hover:text-ink transition-colors cursor-pointer"
                                >
                                  <RotateCcw size={12} strokeWidth={1.6} /> Revert this decision
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuOpenId(null);
                                  deleteDecision(entry.id);
                                  showToast('Decision entry removed.', 'info');
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-ink-soft hover:bg-sunken hover:text-ink transition-colors cursor-pointer"
                              >
                                <Trash2 size={12} strokeWidth={1.6} /> Remove entry
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuOpenId(null);
                                  setClearConfirmOpen(true);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-xs text-negative hover:bg-negative-soft transition-colors cursor-pointer"
                              >
                                <Trash2 size={12} strokeWidth={1.6} /> Clear audit history
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {/* Log decision drawer */}
      <Drawer open={addOpen} onClose={() => setAddOpen(false)} title="Record advisory decision" width={460}>
        <form onSubmit={handleCreateDecision} className="space-y-4">
          <Input
            label="Decision title"
            required
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="e.g. Retirement age revised after career review"
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Decision date"
              type="date"
              required
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
            />
            <Select
              label="Recorded by"
              value={newAuthor}
              onChange={(v) => setNewAuthor(v as DecisionLogEntry['author'])}
              options={AUTHOR_OPTIONS}
            />
          </div>
          <Select
            label="Category"
            value={newCategory}
            onChange={(v) => setNewCategory(v as DecisionLogEntry['category'])}
            options={CATEGORY_OPTIONS}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Previous value"
              value={newOldVal}
              onChange={(e) => setNewOldVal(e.target.value)}
              placeholder="e.g. 55"
            />
            <Input
              label="New value"
              value={newNewVal}
              onChange={(e) => setNewNewVal(e.target.value)}
              placeholder="e.g. 57"
            />
          </div>
          <Input
            label="Impact line"
            value={newSummary}
            onChange={(e) => setNewSummary(e.target.value)}
            placeholder="e.g. +₹62L projected resilience"
            helper="A short measurable consequence shown on the notebook entry."
          />
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-ink" htmlFor="decision-rationale">
              Advisory rationale
            </label>
            <textarea
              id="decision-rationale"
              rows={4}
              value={newRationale}
              onChange={(e) => setNewRationale(e.target.value)}
              placeholder="Why was this change recommended — risk tolerance, stress tests, goal priority…"
              className="w-full px-3 py-2.5 bg-surface border border-border rounded-md text-sm text-ink placeholder:text-faint resize-none leading-relaxed focus:border-accent focus:ring-2 focus:ring-accent-soft focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button type="button" variant="secondary" size="sm" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Save to audit trail
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Revert confirmation */}
      <ConfirmDialog
        open={revertTarget !== null}
        onConfirm={handleRevert}
        onCancel={() => setRevertTarget(null)}
        title="Revert this decision?"
        description={
          revertTarget
            ? `“${revertTarget.actionTitle}” will be rolled back and removed from the notebook. This cannot be undone.`
            : undefined
        }
        confirmLabel="Revert decision"
        danger
      />

      {/* Clear history confirmation */}
      <ConfirmDialog
        open={clearConfirmOpen}
        onConfirm={() => {
          clearDecisionHistory();
          setClearConfirmOpen(false);
          showToast('Decision audit trail cleared.', 'info');
        }}
        onCancel={() => setClearConfirmOpen(false)}
        title="Clear the audit history?"
        description="Every recorded decision will be permanently removed from the notebook. This cannot be undone."
        confirmLabel="Clear history"
        danger
      />
    </div>
  );
};
