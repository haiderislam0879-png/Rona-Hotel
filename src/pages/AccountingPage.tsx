import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle, ChevronDown, ChevronRight, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { apiFetch, formatSar, getTodayRiyadh } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { EmptyState, Modal, NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

export const AccountingPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const [entries, setEntries] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [postingDate, setPostingDate] = useState(getTodayRiyadh());
  const [description, setDescription] = useState('');
  const [saveAsDraft, setSaveAsDraft] = useState(false);
  const [lines, setLines] = useState<{ accountId: string; description: string; debit: string; credit: string }[]>([
    { accountId: '', description: '', debit: '', credit: '' },
    { accountId: '', description: '', debit: '', credit: '' },
  ]);

  const [reverseTarget, setReverseTarget] = useState<any | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
      const [jeRes, acctRes] = await Promise.all([
        apiFetch<{ entries: any[] }>(`/api/journal-entries${qs}`),
        apiFetch<{ accounts: any[] }>('/api/accounts'),
      ]);
      setEntries(jeRes.entries);
      setAccounts(acctRes.accounts.filter((a) => a.isActive));
      if (jeRes.entries.length > 0 && expandedId === null) {
        setExpandedId(jeRes.entries[0].id);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const totalDebit = lines.reduce((s, l) => s + (parseFloat(l.debit) || 0), 0);
  const totalCredit = lines.reduce((s, l) => s + (parseFloat(l.credit) || 0), 0);
  const isBalanced = Math.abs(totalDebit - totalCredit) < 0.005 && totalDebit > 0;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/journal-entries', {
        method: 'POST',
        body: JSON.stringify({
          postingDate,
          description,
          status: saveAsDraft ? 'Draft' : 'Posted',
          lines: lines.map((l) => ({
            accountId: Number(l.accountId),
            description: l.description || description,
            debit: parseFloat(l.debit) || 0,
            credit: parseFloat(l.credit) || 0,
          })),
        }),
      });
      setShowModal(false);
      setDescription('');
      setLines([
        { accountId: '', description: '', debit: '', credit: '' },
        { accountId: '', description: '', debit: '', credit: '' },
      ]);
      setMessage(saveAsDraft ? 'Draft journal entry saved (does not affect reports).' : 'Balanced journal entry posted to General Ledger.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handlePostDraft = async (id: number) => {
    try {
      await apiFetch(`/api/journal-entries/${id}/post`, { method: 'POST' });
      setMessage('Draft journal entry posted.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    try {
      await apiFetch(`/api/journal-entries/${reverseTarget.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reverseReason || 'Accounting correction' }),
      });
      setReverseTarget(null);
      setReverseReason('');
      setMessage('Journal entry reversed with balanced offsetting entry.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Double-Entry Accounting & Journal Ledger"
        subtitle="Inspect balanced journal entries, post manual accounting adjustments, and execute audit-compliant reversals."
        actions={
          hasPermission('accounting.manage') && (
            <button
              type="button"
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Journal Entry</span>
            </button>
          )
        }
      />

      {message && <NoticeBanner tone="success">{message}</NoticeBanner>}
      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {['', 'Posted', 'Draft', 'Reversed'].map((st) => (
            <button
              key={st || 'all'}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                statusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {st || 'All Entries'}
            </button>
          ))}
        </div>
        <span className="text-xs text-slate-500">Posted entries are immutable; corrections require reversals.</span>
      </div>

      {loading ? (
        <div className="h-48 rounded-lg border border-slate-200 bg-white animate-pulse" />
      ) : entries.length === 0 ? (
        <EmptyState title="No Journal Entries" description="Posted revenues, expenses, cash/bank adjustments, and manual entries appear here." />
      ) : (
        <div className="space-y-2.5">
          {entries.map((entry) => {
            const isOpen = expandedId === entry.id;
            return (
              <div key={entry.id} className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                <div
                  onClick={() => setExpandedId(isOpen ? null : entry.id)}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 cursor-pointer hover:bg-slate-50/70"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {isOpen ? <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono-num font-semibold text-slate-900">{entry.entryNumber}</span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono-num text-slate-600">{entry.postingDate}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500 capitalize">{entry.sourceType.replace('_', ' ')}</span>
                        {entry.isDemoData && <span className="text-[10px] text-slate-400">· Demo</span>}
                      </div>
                      <div className="text-xs font-medium text-slate-800 truncate mt-0.5">{entry.description}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <div className="text-right text-xs">
                      <div className="font-mono-num font-semibold text-slate-900">SAR {formatSar(entry.totalDebit)}</div>
                      <div className="text-[11px] text-slate-500">Dr = Cr Balanced</div>
                    </div>
                    <StatusText status={entry.status} />
                    {entry.status === 'Draft' && hasPermission('accounting.manage') && (
                      <button
                        type="button"
                        onClick={() => handlePostDraft(entry.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                      >
                        <CheckCircle className="w-3.5 h-3.5" /> Post
                      </button>
                    )}
                    {entry.status === 'Posted' && hasPermission('accounting.manage') && (
                      <button
                        type="button"
                        onClick={() => setReverseTarget(entry)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:underline"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Reverse
                      </button>
                    )}
                  </div>
                </div>

                {isOpen && (
                  <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-3">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="text-slate-500 border-b border-slate-200">
                          <th className="py-1.5 px-2 font-medium">Account</th>
                          <th className="py-1.5 px-2 font-medium">Line Description</th>
                          <th className="py-1.5 px-2 font-medium text-right">Debit (SAR)</th>
                          <th className="py-1.5 px-2 font-medium text-right">Credit (SAR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {entry.lines.map((l: any) => (
                          <tr key={l.id}>
                            <td className="py-1.5 px-2 font-mono-num text-slate-800 whitespace-nowrap">
                              {l.accountCode} · <span className="font-sans">{l.accountName}</span>
                            </td>
                            <td className="py-1.5 px-2 text-slate-600">{l.description}</td>
                            <td className="py-1.5 px-2 text-right font-mono-num text-slate-900">
                              {l.debit > 0 ? formatSar(l.debit) : '—'}
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono-num text-slate-900">
                              {l.credit > 0 ? formatSar(l.credit) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Manual Journal Entry Modal */}
      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title="New Double-Entry Journal"
        subtitle="Total Debits must strictly equal Total Credits before posting."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleCreate} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Posting Date</label>
              <input type="date" required value={postingDate} onChange={(e) => setPostingDate(e.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Journal Description</label>
              <input type="text" required placeholder="e.g., Accrual of monthly hotel insurance" value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 overflow-hidden">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2 px-3 font-medium">Account</th>
                  <th className="py-2 px-3 font-medium">Line Memo</th>
                  <th className="py-2 px-3 font-medium text-right">Debit</th>
                  <th className="py-2 px-3 font-medium text-right">Credit</th>
                  <th className="py-2 px-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((line, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <select
                        required
                        value={line.accountId}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].accountId = e.target.value;
                          setLines(next);
                        }}
                        className="w-full rounded border border-slate-300 px-2 py-1.5 bg-white"
                      >
                        <option value="">Select Account...</option>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        placeholder="Optional memo"
                        value={line.description}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].description = e.target.value;
                          setLines(next);
                        }}
                        className="w-full rounded border border-slate-300 px-2 py-1.5"
                      />
                    </td>
                    <td className="p-2 w-28">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.debit}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].debit = e.target.value;
                          if (parseFloat(e.target.value) > 0) next[idx].credit = '';
                          setLines(next);
                        }}
                        className="w-full rounded border border-slate-300 px-2 py-1.5 text-right font-mono-num"
                      />
                    </td>
                    <td className="p-2 w-28">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.credit}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].credit = e.target.value;
                          if (parseFloat(e.target.value) > 0) next[idx].debit = '';
                          setLines(next);
                        }}
                        className="w-full rounded border border-slate-300 px-2 py-1.5 text-right font-mono-num"
                      />
                    </td>
                    <td className="p-2 text-center">
                      {lines.length > 2 && (
                        <button type="button" onClick={() => setLines(lines.filter((_, i) => i !== idx))} className="text-slate-400 hover:text-rose-600">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-between bg-slate-50 px-3 py-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setLines([...lines, { accountId: '', description: '', debit: '', credit: '' }])}
                className="text-xs font-medium text-[#0B162C] hover:underline"
              >
                + Add Journal Line
              </button>
              <div className="flex items-center gap-4 font-mono-num">
                <span>Total Dr: <strong>{formatSar(totalDebit)}</strong></span>
                <span>Total Cr: <strong>{formatSar(totalCredit)}</strong></span>
                <span className={isBalanced ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
                  {isBalanced ? 'Balanced' : `Diff: ${formatSar(Math.abs(totalDebit - totalCredit))}`}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <label className="inline-flex items-center gap-2 text-slate-700">
              <input type="checkbox" checked={saveAsDraft} onChange={(e) => setSaveAsDraft(e.target.checked)} />
              <span>Save as Draft</span>
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowModal(false)} className="rounded-lg border border-slate-200 px-4 py-2">Cancel</button>
              <button type="submit" disabled={!isBalanced} className="rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white disabled:opacity-40">
                {saveAsDraft ? 'Save Draft' : 'Post Journal Entry'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(reverseTarget)} onClose={() => setReverseTarget(null)} title={`Reverse ${reverseTarget?.entryNumber ?? ''}`} maxWidth="max-w-md">
        <form onSubmit={handleReverse} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Reversal Reason</label>
            <input type="text" required value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReverseTarget(null)} className="rounded-lg border border-slate-200 px-3 py-2">Cancel</button>
            <button type="submit" className="rounded-lg bg-rose-700 px-4 py-2 font-medium text-white">Confirm Reversal</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
