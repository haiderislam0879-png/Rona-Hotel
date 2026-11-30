import React, { useCallback, useEffect, useState } from 'react';
import { Check, Download, Plus, RotateCcw, Search, Send, X } from 'lucide-react';
import { apiFetch, formatSar, getTodayRiyadh } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { EmptyState, Modal, NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

const EXPENSE_CATEGORIES = [
  'Salaries',
  'Utilities',
  'Maintenance',
  'Supplies',
  'Food purchases',
  'Beverage purchases',
  'Laundry',
  'Marketing',
  'Administrative expenses',
  'Rent',
  'Insurance',
  'Government fees',
  'Other expenses',
];

const PAYMENT_METHODS = ['Bank transfer', 'Cash', 'Card', 'Other'];

export const ExpensesPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const [expenses, setExpenses] = useState<any[]>([]);
  const [monthlySummary, setMonthlySummary] = useState<any[]>([]);
  const [supplierSummary, setSupplierSummary] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [vatConfigs, setVatConfigs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [viewTab, setViewTab] = useState<'ledger' | 'monthly' | 'suppliers'>('ledger');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<any | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const [form, setForm] = useState({
    expenseDate: getTodayRiyadh(),
    category: 'Supplies',
    supplierId: '',
    invoiceNumber: '',
    description: '',
    amountExclVat: '',
    vatConfigId: '',
    paymentMethod: 'Bank transfer',
    attachmentName: '',
    notes: '',
    accountId: '',
    paymentAccountId: '',
  });

  const [supForm, setSupForm] = useState({
    name: '',
    vatNumber: '',
    category: 'Supplies',
    contactPerson: '',
    phone: '',
    email: '',
    paymentTerms: 'Net 30',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (categoryFilter) qs.set('category', categoryFilter);
      if (statusFilter) qs.set('status', statusFilter);

      const [expRes, supRes, acctRes, vatRes] = await Promise.all([
        apiFetch<{ expenses: any[]; monthlySummary: any[]; supplierSummary: any[] }>(`/api/expenses?${qs.toString()}`),
        apiFetch<{ suppliers: any[] }>('/api/suppliers'),
        apiFetch<{ accounts: any[] }>('/api/accounts'),
        apiFetch<{ configs: any[] }>('/api/vat/configs'),
      ]);

      setExpenses(expRes.expenses);
      setMonthlySummary(expRes.monthlySummary);
      setSupplierSummary(expRes.supplierSummary);
      setSuppliers(supRes.suppliers);
      setAccounts(acctRes.accounts);
      setVatConfigs(vatRes.configs);

      const defExp = acctRes.accounts.find((a) => a.code === '5400') || acctRes.accounts.find((a) => a.accountType === 'Expense');
      const defPay = acctRes.accounts.find((a) => a.code === '1110');
      const defVat = vatRes.configs.find((v) => v.isDefault) || vatRes.configs[0];
      setForm((prev) => ({
        ...prev,
        accountId: prev.accountId || (defExp ? String(defExp.id) : ''),
        paymentAccountId: prev.paymentAccountId || (defPay ? String(defPay.id) : ''),
        vatConfigId: prev.vatConfigId || (defVat ? String(defVat.id) : ''),
      }));
    } catch (err: any) {
      setError(err.message || 'Unable to load expenses.');
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedVat = vatConfigs.find((v) => String(v.id) === form.vatConfigId);
  const vatRateNum = selectedVat ? Number(selectedVat.ratePercent) : 15;
  const netNum = parseFloat(form.amountExclVat) || 0;
  const computedVat = Math.round(netNum * (vatRateNum / 100) * 100) / 100;
  const computedTotal = Math.round((netNum + computedVat) * 100) / 100;

  const handleCategoryChange = (cat: string) => {
    const codeMap: Record<string, string> = {
      'Salaries': '5100',
      'Utilities': '5200',
      'Maintenance': '5300',
      'Supplies': '5400',
      'Food purchases': '5500',
      'Beverage purchases': '5600',
      'Laundry': '5700',
      'Marketing': '5800',
      'Administrative expenses': '5900',
      'Rent': '6100',
      'Insurance': '6200',
      'Government fees': '6300',
      'Other expenses': '6900',
    };
    const acct = accounts.find((a) => a.code === codeMap[cat]);
    setForm((prev) => ({
      ...prev,
      category: cat,
      accountId: acct ? String(acct.id) : prev.accountId,
    }));
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          supplierId: form.supplierId ? Number(form.supplierId) : null,
          amountExclVat: Number(form.amountExclVat),
          vatConfigId: form.vatConfigId ? Number(form.vatConfigId) : null,
          accountId: Number(form.accountId),
          paymentAccountId: Number(form.paymentAccountId),
          submitForApproval: true,
        }),
      });
      setShowExpenseModal(false);
      setMessage('Expense voucher submitted for approval.');
      setForm((prev) => ({ ...prev, invoiceNumber: '', description: '', amountExclVat: '', attachmentName: '', notes: '' }));
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ supplier: any }>('/api/suppliers', {
        method: 'POST',
        body: JSON.stringify(supForm),
      });
      setShowSupplierModal(false);
      setSupForm({ name: '', vatNumber: '', category: 'Supplies', contactPerson: '', phone: '', email: '', paymentTerms: 'Net 30' });
      setForm((prev) => ({ ...prev, supplierId: String(res.supplier.id) }));
      setMessage(`Supplier '${res.supplier.name}' added.`);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const runAction = async (id: number, action: 'approve' | 'reject' | 'post', body?: any) => {
    setError(null);
    try {
      await apiFetch(`/api/expenses/${id}/${action}`, {
        method: 'POST',
        body: body ? JSON.stringify(body) : undefined,
      });
      setMessage(`Expense ${action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'posted to General Ledger'}.`);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    try {
      await apiFetch(`/api/expenses/${reverseTarget.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reverseReason || 'Credit note / Correction' }),
      });
      setReverseTarget(null);
      setReverseReason('');
      setMessage('Posted expense reversed via General Ledger reversal entry.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const exportCsv = () => {
    const headers = ['Expense ID', 'Date', 'Category', 'Supplier', 'Invoice #', 'Description', 'Excl. VAT', 'VAT', 'Total (SAR)', 'Payment Method', 'Status'];
    const rows = expenses.map((e) => [
      e.expenseCode, e.expenseDate, e.category, e.supplierName, e.invoiceNumber, e.description, e.amountExclVat, e.vatAmount, e.totalAmount, e.paymentMethod, e.status,
    ]);
    const csv = [headers, ...rows].map((row) => row.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hotel-rona-expenses-${getTodayRiyadh()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Expenses & Suppliers"
        subtitle="Manage hotel vendor invoices, multi-stage expense approvals, Input VAT recovery, and supplier analytics."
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
            {hasPermission('expense.create') && (
              <>
                <button
                  type="button"
                  onClick={() => setShowSupplierModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Supplier</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowExpenseModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Expense</span>
                </button>
              </>
            )}
          </>
        }
      />

      {message && <NoticeBanner tone="success">{message}</NoticeBanner>}
      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setViewTab('ledger')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${viewTab === 'ledger' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            Expense Ledger ({expenses.length})
          </button>
          <button
            type="button"
            onClick={() => setViewTab('monthly')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${viewTab === 'monthly' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            Monthly Summary
          </button>
          <button
            type="button"
            onClick={() => setViewTab('suppliers')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${viewTab === 'suppliers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            Supplier Summary ({suppliers.length})
          </button>
        </div>

        {viewTab === 'ledger' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search vendor, invoice, ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="rounded-md border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All Categories</option>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All Statuses</option>
              <option value="Pending Approval">Pending Approval</option>
              <option value="Approved">Approved</option>
              <option value="Posted">Posted</option>
              <option value="Rejected">Rejected</option>
              <option value="Reversed">Reversed</option>
            </select>
          </div>
        )}
      </div>

      {loading ? (
        <div className="h-48 rounded-lg border border-slate-200 bg-white animate-pulse" />
      ) : viewTab === 'ledger' ? (
        expenses.length === 0 ? (
          <EmptyState title="No Expenses Recorded" description="Create an expense voucher to initiate approval and General Ledger posting." />
        ) : (
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Expense ID</th>
                    <th className="py-2.5 px-4 font-medium">Date</th>
                    <th className="py-2.5 px-4 font-medium">Supplier &amp; Invoice</th>
                    <th className="py-2.5 px-4 font-medium">Category &amp; Description</th>
                    <th className="py-2.5 px-4 font-medium text-right">Excl. VAT</th>
                    <th className="py-2.5 px-4 font-medium text-right">VAT</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total (SAR)</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Workflow</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenses.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono-num text-slate-800 whitespace-nowrap">
                        {e.expenseCode}
                        {e.isDemoData && <span className="ml-1 text-[10px] text-slate-400">· Demo</span>}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-600 whitespace-nowrap">{e.expenseDate}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{e.supplierName}</div>
                        <div className="text-[11px] font-mono-num text-slate-500">{e.invoiceNumber || 'No Invoice #'}</div>
                      </td>
                      <td className="py-2.5 px-4 max-w-xs">
                        <div className="text-slate-900 truncate">{e.description}</div>
                        <div className="text-[11px] text-slate-500">{e.category} · {e.paymentMethod}</div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num text-slate-700 whitespace-nowrap">{formatSar(e.amountExclVat)}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num text-slate-500 whitespace-nowrap">{formatSar(e.vatAmount)}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-slate-900 whitespace-nowrap">{formatSar(e.totalAmount)}</td>
                      <td className="py-2.5 px-4 whitespace-nowrap"><StatusText status={e.status} /></td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {(e.status === 'Pending Approval' || e.status === 'Draft') && hasPermission('expense.approve') && (
                            <>
                              <button
                                type="button"
                                onClick={() => runAction(e.id, 'approve')}
                                className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium"
                              >
                                <Check className="w-3.5 h-3.5" /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => runAction(e.id, 'reject', { reason: 'Rejected during review' })}
                                className="inline-flex items-center gap-1 text-rose-700 hover:underline font-medium"
                              >
                                <X className="w-3.5 h-3.5" /> Reject
                              </button>
                            </>
                          )}
                          {e.status === 'Approved' && hasPermission('expense.post') && (
                            <button
                              type="button"
                              onClick={() => runAction(e.id, 'post')}
                              className="inline-flex items-center gap-1 text-[#0B162C] hover:underline font-medium"
                            >
                              <Send className="w-3.5 h-3.5" /> Post to GL
                            </button>
                          )}
                          {e.status === 'Posted' && hasPermission('expense.reverse') && (
                            <button
                              type="button"
                              onClick={() => setReverseTarget(e)}
                              className="inline-flex items-center gap-1 text-rose-700 hover:underline font-medium"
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
        )
      ) : viewTab === 'monthly' ? (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-medium">Month</th>
                <th className="py-2.5 px-4 font-medium text-right">Posted Vouchers</th>
                <th className="py-2.5 px-4 font-medium text-right">Excl. VAT (SAR)</th>
                <th className="py-2.5 px-4 font-medium text-right">Input VAT (SAR)</th>
                <th className="py-2.5 px-4 font-medium text-right">Total (SAR)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthlySummary.map((m) => (
                <tr key={m.month}>
                  <td className="py-2.5 px-4 font-mono-num font-medium text-slate-900">{m.month}</td>
                  <td className="py-2.5 px-4 text-right font-mono-num">{m.count}</td>
                  <td className="py-2.5 px-4 text-right font-mono-num">{formatSar(m.totalExclVat)}</td>
                  <td className="py-2.5 px-4 text-right font-mono-num">{formatSar(m.vatAmount)}</td>
                  <td className="py-2.5 px-4 text-right font-mono-num font-semibold">{formatSar(m.totalAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-xs text-slate-900">Supplier Spend Summary (Posted)</div>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-4 font-medium">Supplier</th>
                  <th className="py-2 px-4 font-medium text-right">Invoices</th>
                  <th className="py-2 px-4 font-medium text-right">Total (SAR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {supplierSummary.map((s) => (
                  <tr key={s.supplierName}>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{s.supplierName}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num">{s.count}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-semibold">{formatSar(s.totalAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-xs text-slate-900">Registered Hotel Suppliers</div>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-4 font-medium">Code / Name</th>
                  <th className="py-2 px-4 font-medium">VAT Number</th>
                  <th className="py-2 px-4 font-medium">Terms</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {suppliers.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{s.name}</div>
                      <div className="text-[11px] font-mono-num text-slate-500">{s.code} · {s.category}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-600">{s.vatNumber || '—'}</td>
                    <td className="py-2.5 px-4 text-slate-600">{s.paymentTerms}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New Expense Modal */}
      <Modal
        open={showExpenseModal}
        onClose={() => setShowExpenseModal(false)}
        title="New Hotel Expense Voucher"
        subtitle="Submitted for management approval before posting to General Ledger."
      >
        <form onSubmit={handleCreateExpense} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Expense Date</label>
              <input
                type="date"
                required
                value={form.expenseDate}
                onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Expense Category</label>
              <select
                value={form.category}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white"
              >
                {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Supplier</label>
              <select
                value={form.supplierId}
                onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white"
              >
                <option value="">Internal / Non-Supplier Disbursement</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Supplier Invoice Number</label>
              <input
                type="text"
                placeholder="INV-2026-..."
                value={form.invoiceNumber}
                onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Description</label>
            <input
              type="text"
              required
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Amount Excl. VAT (SAR)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.amountExclVat}
                onChange={(e) => setForm({ ...form, amountExclVat: e.target.value })}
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
                {vatConfigs.filter((v) => v.isActive && v.appliesTo !== 'Revenue').map((v) => (
                  <option key={v.id} value={v.id}>{v.name} ({v.ratePercent}%)</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Total Incl. VAT (SAR)</label>
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num font-semibold">
                {formatSar(computedTotal)} <span className="text-[11px] font-normal text-slate-500">(VAT: {formatSar(computedVat)})</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Payment Method</label>
              <select
                value={form.paymentMethod}
                onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white"
              >
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Debit Expense Account</label>
              <select
                value={form.accountId}
                onChange={(e) => setForm({ ...form, accountId: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white"
              >
                {accounts.filter((a) => a.accountType === 'Expense' && a.isActive).map((a) => (
                  <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Credit Payment Account</label>
              <select
                value={form.paymentAccountId}
                onChange={(e) => setForm({ ...form, paymentAccountId: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white"
              >
                {accounts.filter((a) => ['Asset', 'Liability'].includes(a.accountType) && a.isActive).map((a) => (
                  <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Attachment Reference / File Name</label>
              <input
                type="text"
                placeholder="e.g., sec-bill-nov2026.pdf"
                value={form.attachmentName}
                onChange={(e) => setForm({ ...form, attachmentName: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Notes</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button type="button" onClick={() => setShowExpenseModal(false)} className="rounded-lg border border-slate-200 px-4 py-2">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white hover:bg-slate-800">
              Submit for Approval
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Supplier Modal */}
      <Modal open={showSupplierModal} onClose={() => setShowSupplierModal(false)} title="Add Hotel Supplier" maxWidth="max-w-lg">
        <form onSubmit={handleCreateSupplier} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Supplier Name</label>
            <input type="text" required value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Saudi VAT Number (15 digits)</label>
              <input type="text" value={supForm.vatNumber} onChange={(e) => setSupForm({ ...supForm, vatNumber: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Category</label>
              <select value={supForm.category} onChange={(e) => setSupForm({ ...supForm, category: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Contact Person</label>
              <input type="text" value={supForm.contactPerson} onChange={(e) => setSupForm({ ...supForm, contactPerson: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Phone</label>
              <input type="text" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button type="button" onClick={() => setShowSupplierModal(false)} className="rounded-lg border border-slate-200 px-3 py-2">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white">Save Supplier</button>
          </div>
        </form>
      </Modal>

      {/* Reverse Expense Modal */}
      <Modal open={Boolean(reverseTarget)} onClose={() => setReverseTarget(null)} title={`Reverse Expense ${reverseTarget?.expenseCode ?? ''}`} maxWidth="max-w-md">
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
