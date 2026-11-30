import React, { useCallback, useEffect, useState } from 'react';
import { Download, Eye, Plus, RotateCcw, Search, CheckCircle } from 'lucide-react';
import { apiFetch, formatSar, getTodayRiyadh } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { EmptyState, Modal, NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

const REVENUE_CATEGORIES = [
  'Room revenue',
  'Restaurant and food revenue',
  'Beverage revenue',
  'Laundry',
  'Room service',
  'Additional hotel services',
  'Other revenue',
];

const PAYMENT_METHODS = ['Cash', 'Bank transfer', 'Card', 'Other'];

export const RevenuePage: React.FC = () => {
  const { hasPermission } = useAuth();
  const [revenues, setRevenues] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [vatConfigs, setVatConfigs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [viewItem, setViewItem] = useState<any | null>(null);
  const [reverseTarget, setReverseTarget] = useState<any | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // Form state
  const [form, setForm] = useState({
    transactionDate: getTodayRiyadh(),
    category: 'Room revenue',
    description: '',
    amountBeforeVat: '',
    vatConfigId: '',
    paymentMethod: 'Card',
    referenceNumber: '',
    notes: '',
    accountId: '',
    depositAccountId: '',
    status: 'Posted' as 'Draft' | 'Posted',
  });
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (categoryFilter) qs.set('category', categoryFilter);
      if (methodFilter) qs.set('paymentMethod', methodFilter);
      if (statusFilter) qs.set('status', statusFilter);

      const [revRes, acctRes, vatRes] = await Promise.all([
        apiFetch<{ revenues: any[] }>(`/api/revenues?${qs.toString()}`),
        apiFetch<{ accounts: any[] }>('/api/accounts'),
        apiFetch<{ configs: any[] }>('/api/vat/configs'),
      ]);
      setRevenues(revRes.revenues);
      setAccounts(acctRes.accounts);
      setVatConfigs(vatRes.configs);

      const defaultRevAcct = acctRes.accounts.find((a) => a.code === '4100');
      const defaultDepositAcct = acctRes.accounts.find((a) => a.code === '1120') || acctRes.accounts.find((a) => a.code === '1010');
      const defaultVat = vatRes.configs.find((v) => v.isDefault) || vatRes.configs[0];
      setForm((prev) => ({
        ...prev,
        accountId: prev.accountId || (defaultRevAcct ? String(defaultRevAcct.id) : ''),
        depositAccountId: prev.depositAccountId || (defaultDepositAcct ? String(defaultDepositAcct.id) : ''),
        vatConfigId: prev.vatConfigId || (defaultVat ? String(defaultVat.id) : ''),
      }));
    } catch (err: any) {
      setError(err.message || 'Failed to load revenues.');
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, methodFilter, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedVat = vatConfigs.find((v) => String(v.id) === form.vatConfigId);
  const vatRateNum = selectedVat ? Number(selectedVat.ratePercent) : 15;
  const netNum = parseFloat(form.amountBeforeVat) || 0;
  const computedVat = Math.round(netNum * (vatRateNum / 100) * 100) / 100;
  const computedTotal = Math.round((netNum + computedVat) * 100) / 100;

  const handleCategoryChange = (cat: string) => {
    const codeMap: Record<string, string> = {
      'Room revenue': '4100',
      'Restaurant and food revenue': '4200',
      'Beverage revenue': '4300',
      'Laundry': '4400',
      'Room service': '4500',
      'Additional hotel services': '4600',
      'Other revenue': '4900',
    };
    const match = accounts.find((a) => a.code === codeMap[cat]);
    setForm((prev) => ({
      ...prev,
      category: cat,
      accountId: match ? String(match.id) : prev.accountId,
    }));
  };

  const handlePaymentMethodChange = (method: string) => {
    const depCode = method === 'Cash' ? '1010' : method === 'Card' ? '1120' : '1110';
    const match = accounts.find((a) => a.code === depCode);
    setForm((prev) => ({
      ...prev,
      paymentMethod: method,
      depositAccountId: match ? String(match.id) : prev.depositAccountId,
    }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch('/api/revenues', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          amountBeforeVat: Number(form.amountBeforeVat),
          vatConfigId: form.vatConfigId ? Number(form.vatConfigId) : null,
          accountId: Number(form.accountId),
          depositAccountId: Number(form.depositAccountId),
        }),
      });
      setShowModal(false);
      setActionMessage(`Revenue transaction recorded (${form.status}).`);
      setForm((prev) => ({ ...prev, description: '', amountBeforeVat: '', referenceNumber: '', notes: '' }));
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Unable to record revenue.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostDraft = async (id: number) => {
    try {
      await apiFetch(`/api/revenues/${id}/post`, { method: 'POST' });
      setActionMessage('Draft revenue posted to General Ledger.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    try {
      await apiFetch(`/api/revenues/${reverseTarget.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reverseReason || 'Correction / Cancellation' }),
      });
      setReverseTarget(null);
      setReverseReason('');
      setActionMessage('Revenue reversed with offsetting General Ledger journal entry.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const exportCsv = () => {
    const headers = ['Transaction ID', 'Date', 'Category', 'Description', 'Amount Before VAT (SAR)', 'VAT (SAR)', 'Total (SAR)', 'Payment Method', 'Reference', 'Status', 'Created By'];
    const rows = revenues.map((r) => [
      r.transactionCode, r.transactionDate, r.category, r.description, r.amountBeforeVat, r.vatAmount, r.totalAmount, r.paymentMethod, r.referenceNumber, r.status, r.createdByName,
    ]);
    const csv = [headers, ...rows].map((row) => row.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hotel-rona-revenues-${getTodayRiyadh()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const postedTotal = revenues.filter((r) => r.status === 'Posted').reduce((s, r) => s + r.totalAmount, 0);
  const postedVat = revenues.filter((r) => r.status === 'Posted').reduce((s, r) => s + r.vatAmount, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Revenue Management"
        subtitle="Record room, F&B, laundry, and hotel service revenues with automatic double-entry posting and Saudi VAT."
        actions={
          <>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            {hasPermission('revenue.create') && (
              <button
                type="button"
                onClick={() => setShowModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record Revenue</span>
              </button>
            )}
          </>
        }
      />

      {actionMessage && <NoticeBanner tone="success">{actionMessage}</NoticeBanner>}
      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      {/* Summary & Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Posted Gross Revenue (Filtered)</div>
          <div className="mt-1 text-xl font-semibold text-slate-900 font-mono-num">SAR {formatSar(postedTotal)}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Output VAT Collected</div>
          <div className="mt-1 text-xl font-semibold text-slate-900 font-mono-num">SAR {formatSar(postedVat)}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Transactions Shown</div>
          <div className="mt-1 text-xl font-semibold text-slate-900 font-mono-num">{revenues.length}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-3.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search ID, description, reference..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-md border border-slate-200 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-slate-400"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs bg-white"
        >
          <option value="">All Categories</option>
          {REVENUE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs bg-white"
        >
          <option value="">All Payment Methods</option>
          {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs bg-white"
        >
          <option value="">All Statuses</option>
          <option value="Posted">Posted</option>
          <option value="Draft">Draft</option>
          <option value="Reversed">Reversed</option>
        </select>
      </div>

      {loading ? (
        <div className="h-48 rounded-lg border border-slate-200 bg-white animate-pulse" />
      ) : revenues.length === 0 ? (
        <EmptyState
          title="No Revenue Records Found"
          description="Record room check-ins, restaurant receipts, or hotel services to begin tracking revenue and Saudi Output VAT."
        />
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Transaction ID</th>
                  <th className="py-2.5 px-4 font-medium">Date</th>
                  <th className="py-2.5 px-4 font-medium">Category &amp; Description</th>
                  <th className="py-2.5 px-4 font-medium">Method / Ref</th>
                  <th className="py-2.5 px-4 font-medium text-right">Excl. VAT</th>
                  <th className="py-2.5 px-4 font-medium text-right">VAT</th>
                  <th className="py-2.5 px-4 font-medium text-right">Total (SAR)</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {revenues.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono-num text-slate-800 whitespace-nowrap">
                      {r.transactionCode}
                      {r.isDemoData && <span className="ml-1 text-[10px] text-slate-400">· Demo</span>}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-600 whitespace-nowrap">{r.transactionDate}</td>
                    <td className="py-2.5 px-4 max-w-xs">
                      <div className="font-medium text-slate-900 truncate">{r.description}</div>
                      <div className="text-[11px] text-slate-500">{r.category} · {r.createdByName || 'Staff'}</div>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-slate-600">
                      <div>{r.paymentMethod}</div>
                      {r.referenceNumber && <div className="text-[11px] font-mono-num text-slate-400">{r.referenceNumber}</div>}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-slate-700 whitespace-nowrap">{formatSar(r.amountBeforeVat)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-slate-500 whitespace-nowrap">{formatSar(r.vatAmount)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap">{formatSar(r.totalAmount)}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap"><StatusText status={r.status} /></td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewItem(r)}
                          className="p-1 text-slate-500 hover:text-slate-900"
                          title="View Details"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {r.status === 'Draft' && hasPermission('revenue.create') && (
                          <button
                            type="button"
                            onClick={() => handlePostDraft(r.id)}
                            className="inline-flex items-center gap-1 text-emerald-700 hover:underline text-xs font-medium"
                          >
                            <CheckCircle className="w-3.5 h-3.5" /> Post
                          </button>
                        )}
                        {r.status === 'Posted' && hasPermission('revenue.reverse') && (
                          <button
                            type="button"
                            onClick={() => setReverseTarget(r)}
                            className="inline-flex items-center gap-1 text-rose-700 hover:underline text-xs font-medium"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Reverse
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Revenue Modal */}
      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title="Record Hotel Revenue Transaction"
        subtitle="Automatically generates balanced double-entry journal lines and Saudi Output VAT records when posted."
      >
        <form onSubmit={handleCreate} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Transaction Date</label>
              <input
                type="date"
                required
                value={form.transactionDate}
                onChange={(e) => setForm({ ...form, transactionDate: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Revenue Category</label>
              <select
                value={form.category}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white"
              >
                {REVENUE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Description</label>
            <input
              type="text"
              required
              placeholder="e.g., Executive Suite Check-ins / Pearl Restaurant Dinner Service"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Amount Before VAT (SAR)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.amountBeforeVat}
                onChange={(e) => setForm({ ...form, amountBeforeVat: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">VAT Classification</label>
              <select
                value={form.vatConfigId}
                onChange={(e) => setForm({ ...form, vatConfigId: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white"
              >
                {vatConfigs.filter((v) => v.isActive && v.appliesTo !== 'Expense').map((v) => (
                  <option key={v.id} value={v.id}>{v.name} ({v.ratePercent}%)</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Total Incl. VAT (SAR)</label>
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num font-semibold text-slate-900">
                {formatSar(computedTotal)} <span className="text-[11px] font-normal text-slate-500">(VAT: {formatSar(computedVat)})</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Payment Method</label>
              <select
                value={form.paymentMethod}
                onChange={(e) => handlePaymentMethodChange(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white"
              >
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Reference Number</label>
              <input
                type="text"
                placeholder="POS Batch / Receipt / Transfer Ref"
                value={form.referenceNumber}
                onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Credit Revenue GL Account</label>
              <select
                value={form.accountId}
                onChange={(e) => setForm({ ...form, accountId: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white"
              >
                {accounts.filter((a) => a.accountType === 'Revenue' && a.isActive).map((a) => (
                  <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Debit Deposit GL Account</label>
              <select
                value={form.depositAccountId}
                onChange={(e) => setForm({ ...form, depositAccountId: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white"
              >
                {accounts.filter((a) => a.accountType === 'Asset' && a.isActive).map((a) => (
                  <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-200">
            <label className="inline-flex items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={form.status === 'Draft'}
                onChange={(e) => setForm({ ...form, status: e.target.checked ? 'Draft' : 'Posted' })}
              />
              <span>Save as Draft (do not post to General Ledger yet)</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {submitting ? 'Saving...' : form.status === 'Draft' ? 'Save Draft' : 'Post Revenue'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* View Detail Modal */}
      <Modal open={Boolean(viewItem)} onClose={() => setViewItem(null)} title={`Revenue ${viewItem?.transactionCode ?? ''}`}>
        {viewItem && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3 border-b border-slate-100 pb-3">
              <div><span className="text-slate-500">Date:</span> <span className="font-mono-num font-medium">{viewItem.transactionDate}</span></div>
              <div><span className="text-slate-500">Status:</span> <StatusText status={viewItem.status} /></div>
              <div><span className="text-slate-500">Category:</span> <span className="font-medium">{viewItem.category}</span></div>
              <div><span className="text-slate-500">Payment Method:</span> <span className="font-medium">{viewItem.paymentMethod}</span></div>
              <div><span className="text-slate-500">Reference:</span> <span className="font-mono-num">{viewItem.referenceNumber || '—'}</span></div>
              <div><span className="text-slate-500">Created By:</span> <span>{viewItem.createdByName || viewItem.createdByUid}</span></div>
            </div>
            <div><span className="text-slate-500">Description:</span><div className="mt-1 font-medium text-slate-900">{viewItem.description}</div></div>
            <div className="grid grid-cols-3 gap-3 rounded-lg bg-slate-50 p-3">
              <div><div className="text-slate-500">Before VAT</div><div className="font-mono-num font-medium">SAR {formatSar(viewItem.amountBeforeVat)}</div></div>
              <div><div className="text-slate-500">VAT ({viewItem.vatRate}%)</div><div className="font-mono-num font-medium">SAR {formatSar(viewItem.vatAmount)}</div></div>
              <div><div className="text-slate-500">Total Amount</div><div className="font-mono-num font-semibold text-slate-900">SAR {formatSar(viewItem.totalAmount)}</div></div>
            </div>
            {viewItem.notes && <div><span className="text-slate-500">Notes:</span><p className="mt-1 text-slate-700">{viewItem.notes}</p></div>}
          </div>
        )}
      </Modal>

      {/* Reverse Modal */}
      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title={`Reverse Revenue ${reverseTarget?.transactionCode ?? ''}`}
        subtitle="Creates an offsetting General Ledger reversal entry while preserving the original audit record."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleReverse} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Reason for Reversal</label>
            <input
              type="text"
              required
              placeholder="e.g., Guest refund / Duplicate entry correction"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReverseTarget(null)} className="rounded-lg border border-slate-200 px-3 py-2">Cancel</button>
            <button type="submit" className="rounded-lg bg-rose-700 px-4 py-2 font-medium text-white hover:bg-rose-800">Confirm Reversal</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
