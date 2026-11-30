import React, { useCallback, useEffect, useState } from 'react';
import { Calculator, Plus } from 'lucide-react';
import { apiFetch, formatSar, getTodayRiyadh } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { Modal, NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

export const CashManagementPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const [cashAccounts, setCashAccounts] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [reconciliations, setReconciliations] = useState<any[]>([]);
  const [glAccounts, setGlAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [showTxModal, setShowTxModal] = useState(false);
  const [showRecModal, setShowRecModal] = useState(false);

  const [txForm, setTxForm] = useState({
    cashAccountId: '',
    transactionDate: getTodayRiyadh(),
    type: 'Adjustment',
    adjustmentDirection: 'increase',
    offsetAccountId: '',
    amount: '',
    referenceNumber: '',
    description: '',
  });

  const [recForm, setRecForm] = useState({
    cashAccountId: '',
    reconciliationDate: getTodayRiyadh(),
    actualCountedBalance: '',
    notes: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cashRes, acctRes] = await Promise.all([
        apiFetch<{ cashAccounts: any[]; transactions: any[]; reconciliations: any[] }>('/api/cash/overview'),
        apiFetch<{ accounts: any[] }>('/api/accounts'),
      ]);
      setCashAccounts(cashRes.cashAccounts);
      setTransactions(cashRes.transactions);
      setReconciliations(cashRes.reconciliations);
      setGlAccounts(acctRes.accounts.filter((a) => a.isActive));

      if (cashRes.cashAccounts.length > 0) {
        const firstId = String(cashRes.cashAccounts[0].id);
        setTxForm((p) => ({ ...p, cashAccountId: p.cashAccountId || firstId }));
        setRecForm((p) => ({ ...p, cashAccountId: p.cashAccountId || firstId }));
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRecordTx = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/cash/transactions', {
        method: 'POST',
        body: JSON.stringify({
          ...txForm,
          cashAccountId: Number(txForm.cashAccountId),
          offsetAccountId: Number(txForm.offsetAccountId),
          amount: Number(txForm.amount),
        }),
      });
      setShowTxModal(false);
      setTxForm((p) => ({ ...p, amount: '', referenceNumber: '', description: '' }));
      setMessage('Cash movement recorded and posted to General Ledger.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ reconciliation: any }>('/api/cash/reconciliations', {
        method: 'POST',
        body: JSON.stringify({
          ...recForm,
          cashAccountId: Number(recForm.cashAccountId),
          actualCountedBalance: Number(recForm.actualCountedBalance),
        }),
      });
      setShowRecModal(false);
      setRecForm((p) => ({ ...p, actualCountedBalance: '', notes: '' }));
      setMessage(`Cash reconciliation saved (${res.reconciliation.status}).`);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Daily Cash Management"
        subtitle="Track Front Desk & Petty Cash balances, cash receipts, disbursements, adjustments, and daily count reconciliations."
        actions={
          hasPermission('cash.manage') && (
            <>
              <button
                type="button"
                onClick={() => setShowRecModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>Reconcile Cash by Date</span>
              </button>
              <button
                type="button"
                onClick={() => setShowTxModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Cash Entry / Adjustment</span>
              </button>
            </>
          )
        }
      />

      {message && <NoticeBanner tone="success">{message}</NoticeBanner>}
      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {cashAccounts.map((c) => (
          <div key={c.id} className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-xs font-mono-num text-slate-500">{c.code} · {c.location}</div>
                <h2 className="text-base font-semibold text-slate-900 mt-0.5">{c.name}</h2>
              </div>
              <StatusText status={c.isActive ? 'Active' : 'Inactive'} />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4 pt-3 border-t border-slate-100 text-xs">
              <div>
                <div className="text-slate-500">Opening Balance</div>
                <div className="font-mono-num font-medium text-slate-700 mt-0.5">SAR {formatSar(c.openingBalance)}</div>
              </div>
              <div>
                <div className="text-slate-500">Current Closing Balance</div>
                <div className="font-mono-num text-lg font-semibold text-slate-900 mt-0.5">SAR {formatSar(c.currentBalance)}</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Daily Reconciliations */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">
          Daily Cash Reconciliation Reports
        </div>
        {reconciliations.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">No cash reconciliations recorded yet. Click &quot;Reconcile Cash by Date&quot; to verify physical drawer counts.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-4 font-medium">Date</th>
                  <th className="py-2 px-4 font-medium text-right">Opening</th>
                  <th className="py-2 px-4 font-medium text-right">Receipts</th>
                  <th className="py-2 px-4 font-medium text-right">Payments</th>
                  <th className="py-2 px-4 font-medium text-right">Expected Closing</th>
                  <th className="py-2 px-4 font-medium text-right">Actual Counted</th>
                  <th className="py-2 px-4 font-medium text-right">Difference</th>
                  <th className="py-2 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reconciliations.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-mono-num">{r.reconciliationDate}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num">{formatSar(r.openingBalance)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-emerald-700">{formatSar(r.totalReceipts)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-rose-700">{formatSar(r.totalPayments)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-medium">{formatSar(r.expectedClosingBalance)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-semibold">{formatSar(r.actualCountedBalance)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num">{formatSar(r.difference)}</td>
                    <td className="py-2.5 px-4"><StatusText status={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Cash Transaction History */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">Cash Transaction History</div>
        {loading ? (
          <div className="h-32 animate-pulse" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-4 font-medium">Date</th>
                  <th className="py-2 px-4 font-medium">Type</th>
                  <th className="py-2 px-4 font-medium">Reference</th>
                  <th className="py-2 px-4 font-medium">Description</th>
                  <th className="py-2 px-4 font-medium text-right">Amount (SAR)</th>
                  <th className="py-2 px-4 font-medium text-right">Running Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 px-4 font-mono-num text-slate-600">{t.transactionDate}</td>
                    <td className="py-2.5 px-4 font-medium">{t.type}</td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-600">{t.referenceNumber}</td>
                    <td className="py-2.5 px-4 text-slate-800">{t.description}</td>
                    <td className={`py-2.5 px-4 text-right font-mono-num font-medium ${t.type === 'Receipt' ? 'text-emerald-700' : 'text-slate-900'}`}>
                      {formatSar(t.amount)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-slate-700">{formatSar(t.balanceAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={showTxModal} onClose={() => setShowTxModal(false)} title="Record Cash Movement / Adjustment">
        <form onSubmit={handleRecordTx} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Cash Register</label>
              <select value={txForm.cashAccountId} onChange={(e) => setTxForm({ ...txForm, cashAccountId: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                {cashAccounts.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Date</label>
              <input type="date" required value={txForm.transactionDate} onChange={(e) => setTxForm({ ...txForm, transactionDate: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Movement Type</label>
              <select value={txForm.type} onChange={(e) => setTxForm({ ...txForm, type: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                <option value="Receipt">Cash Receipt</option>
                <option value="Payment">Cash Payment</option>
                <option value="Adjustment">Cash Adjustment</option>
              </select>
            </div>
            {txForm.type === 'Adjustment' && (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Adjustment Direction</label>
                <select value={txForm.adjustmentDirection} onChange={(e) => setTxForm({ ...txForm, adjustmentDirection: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                  <option value="increase">Increase Cash (Overage)</option>
                  <option value="decrease">Decrease Cash (Shortage / Deposit)</option>
                </select>
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Offset GL Account</label>
              <select required value={txForm.offsetAccountId} onChange={(e) => setTxForm({ ...txForm, offsetAccountId: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                <option value="">Select Account...</option>
                {glAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Amount (SAR)</label>
              <input type="number" step="0.01" min="0.01" required value={txForm.amount} onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Description</label>
            <input type="text" required value={txForm.description} onChange={(e) => setTxForm({ ...txForm, description: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setShowTxModal(false)} className="rounded-lg border border-slate-200 px-3 py-2">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white">Post Cash Entry</button>
          </div>
        </form>
      </Modal>

      <Modal open={showRecModal} onClose={() => setShowRecModal(false)} title="Reconcile Cash Register by Date" maxWidth="max-w-md">
        <form onSubmit={handleReconcile} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Cash Register</label>
            <select value={recForm.cashAccountId} onChange={(e) => setRecForm({ ...recForm, cashAccountId: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
              {cashAccounts.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Reconciliation Date</label>
            <input type="date" required value={recForm.reconciliationDate} onChange={(e) => setRecForm({ ...recForm, reconciliationDate: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Actual Physical Counted Cash (SAR)</label>
            <input type="number" step="0.01" required value={recForm.actualCountedBalance} onChange={(e) => setRecForm({ ...recForm, actualCountedBalance: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Shift / Audit Notes</label>
            <input type="text" value={recForm.notes} onChange={(e) => setRecForm({ ...recForm, notes: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setShowRecModal(false)} className="rounded-lg border border-slate-200 px-3 py-2">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white">Save Reconciliation</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
