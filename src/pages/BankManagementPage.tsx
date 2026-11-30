import React, { useCallback, useEffect, useState } from 'react';
import { CheckSquare, Plus, Scale, Square } from 'lucide-react';
import { apiFetch, formatSar, getTodayRiyadh } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { Modal, NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

export const BankManagementPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [reconciliations, setReconciliations] = useState<any[]>([]);
  const [glAccounts, setGlAccounts] = useState<any[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [showAcctModal, setShowAcctModal] = useState(false);
  const [showTxModal, setShowTxModal] = useState(false);
  const [showRecModal, setShowRecModal] = useState(false);

  const [acctForm, setAcctForm] = useState({ bankName: '', accountName: '', last4Digits: '', accountId: '', openingBalance: '0' });
  const [txForm, setTxForm] = useState({
    bankAccountId: '',
    type: 'Deposit',
    targetBankAccountId: '',
    offsetAccountId: '',
    transactionDate: getTodayRiyadh(),
    amount: '',
    referenceNumber: '',
    description: '',
  });
  const [recForm, setRecForm] = useState({
    bankAccountId: '',
    statementDate: getTodayRiyadh(),
    statementClosingBalance: '',
    notes: '',
  });

  const loadData = useCallback(async () => {
    try {
      const qs = selectedBankId ? `?bankAccountId=${selectedBankId}` : '';
      const [bankRes, acctRes] = await Promise.all([
        apiFetch<{ bankAccounts: any[]; transactions: any[]; reconciliations: any[] }>(`/api/banks/overview${qs}`),
        apiFetch<{ accounts: any[] }>('/api/accounts'),
      ]);
      setBankAccounts(bankRes.bankAccounts);
      setTransactions(bankRes.transactions);
      setReconciliations(bankRes.reconciliations);
      setGlAccounts(acctRes.accounts.filter((a) => a.isActive));

      if (bankRes.bankAccounts.length > 0) {
        const firstId = String(bankRes.bankAccounts[0].id);
        setTxForm((p) => ({ ...p, bankAccountId: p.bankAccountId || firstId }));
        setRecForm((p) => ({ ...p, bankAccountId: p.bankAccountId || firstId }));
      }
    } catch (err: any) {
      setError(err.message);
    }
  }, [selectedBankId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/banks/accounts', {
        method: 'POST',
        body: JSON.stringify({
          ...acctForm,
          accountId: Number(acctForm.accountId),
          openingBalance: Number(acctForm.openingBalance),
        }),
      });
      setShowAcctModal(false);
      setAcctForm({ bankName: '', accountName: '', last4Digits: '', accountId: '', openingBalance: '0' });
      setMessage('Bank account registered (masked IBAN only; no banking credentials stored).');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleRecordTx = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/banks/transactions', {
        method: 'POST',
        body: JSON.stringify({
          ...txForm,
          bankAccountId: Number(txForm.bankAccountId),
          targetBankAccountId: txForm.targetBankAccountId ? Number(txForm.targetBankAccountId) : null,
          offsetAccountId: txForm.offsetAccountId ? Number(txForm.offsetAccountId) : null,
          amount: Number(txForm.amount),
        }),
      });
      setShowTxModal(false);
      setTxForm((p) => ({ ...p, amount: '', referenceNumber: '', description: '' }));
      setMessage('Bank transaction recorded with double-entry journal.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleToggleReconcile = async (id: number) => {
    try {
      await apiFetch(`/api/banks/transactions/${id}/toggle-reconcile`, { method: 'POST' });
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSaveRec = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ reconciliation: any }>('/api/banks/reconciliations', {
        method: 'POST',
        body: JSON.stringify({
          ...recForm,
          bankAccountId: Number(recForm.bankAccountId),
          statementClosingBalance: Number(recForm.statementClosingBalance),
        }),
      });
      setShowRecModal(false);
      setRecForm((p) => ({ ...p, statementClosingBalance: '', notes: '' }));
      setMessage(`Bank reconciliation saved (${res.reconciliation.status}).`);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Bank Management"
        subtitle="Manage Hotel Rona SAR bank accounts, deposits, withdrawals, inter-bank transfers, and statement reconciliation. No banking credentials are ever stored."
        actions={
          hasPermission('bank.manage') && (
            <>
              <button type="button" onClick={() => setShowAcctModal(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap">
                <Plus className="w-3.5 h-3.5" /> Add Bank Account
              </button>
              <button type="button" onClick={() => setShowRecModal(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap">
                <Scale className="w-3.5 h-3.5" /> Reconcile Statement
              </button>
              <button type="button" onClick={() => setShowTxModal(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap">
                <Plus className="w-3.5 h-3.5" /> Bank Movement / Transfer
              </button>
            </>
          )
        }
      />

      {message && <NoticeBanner tone="success">{message}</NoticeBanner>}
      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {bankAccounts.map((b) => (
          <div
            key={b.id}
            onClick={() => setSelectedBankId(selectedBankId === String(b.id) ? '' : String(b.id))}
            className={`cursor-pointer rounded-lg border p-5 transition-colors ${
              selectedBankId === String(b.id) ? 'border-[#0B162C] bg-slate-50' : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <div className="flex items-start justify-between">
              <div>
                <div className="text-xs font-medium text-slate-500">{b.bankName}</div>
                <div className="text-sm font-semibold text-slate-900 mt-0.5">{b.accountName}</div>
                <div className="text-xs font-mono-num text-slate-500 mt-1">{b.ibanMasked}</div>
              </div>
              <StatusText status={b.isActive ? 'Active' : 'Inactive'} />
            </div>
            <div className="mt-4 pt-3 border-t border-slate-100 flex justify-between items-baseline text-xs">
              <span className="text-slate-500">Current Balance</span>
              <span className="text-lg font-semibold font-mono-num text-slate-900">SAR {formatSar(b.currentBalance)}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Bank Reconciliation Reports */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">Bank Reconciliation Reports</div>
        {reconciliations.length === 0 ? (
          <p className="p-4 text-xs text-slate-500">No bank statement reconciliations recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-4 font-medium">Statement Date</th>
                  <th className="py-2 px-4 font-medium text-right">Book Balance</th>
                  <th className="py-2 px-4 font-medium text-right">Statement Balance</th>
                  <th className="py-2 px-4 font-medium text-right">Difference</th>
                  <th className="py-2 px-4 font-medium">Status</th>
                  <th className="py-2 px-4 font-medium">Reconciled By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reconciliations.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-mono-num">{r.statementDate}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num">{formatSar(r.bookClosingBalance)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-semibold">{formatSar(r.statementClosingBalance)}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num">{formatSar(r.difference)}</td>
                    <td className="py-2.5 px-4"><StatusText status={r.status} /></td>
                    <td className="py-2.5 px-4 text-slate-600">{r.reconciledByName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Bank Transactions */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs font-semibold text-slate-900">
          <span>Bank Transactions {selectedBankId ? '(Filtered by Selected Account)' : ''}</span>
          {selectedBankId && (
            <button type="button" onClick={() => setSelectedBankId('')} className="text-slate-500 hover:text-slate-900 font-normal">
              Show All Accounts
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2 px-4 font-medium">Reconciled</th>
                <th className="py-2 px-4 font-medium">Date</th>
                <th className="py-2 px-4 font-medium">Type</th>
                <th className="py-2 px-4 font-medium">Reference</th>
                <th className="py-2 px-4 font-medium">Description</th>
                <th className="py-2 px-4 font-medium text-right">Amount (SAR)</th>
                <th className="py-2 px-4 font-medium text-right">Balance After</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.map((t) => (
                <tr key={t.id}>
                  <td className="py-2.5 px-4">
                    <button
                      type="button"
                      disabled={!hasPermission('bank.manage')}
                      onClick={() => handleToggleReconcile(t.id)}
                      className="inline-flex items-center gap-1 text-slate-600 hover:text-emerald-700"
                    >
                      {t.isReconciled ? <CheckSquare className="w-4 h-4 text-emerald-700" /> : <Square className="w-4 h-4 text-slate-400" />}
                    </button>
                  </td>
                  <td className="py-2.5 px-4 font-mono-num">{t.transactionDate}</td>
                  <td className="py-2.5 px-4 font-medium">{t.type}</td>
                  <td className="py-2.5 px-4 font-mono-num text-slate-600">{t.referenceNumber}</td>
                  <td className="py-2.5 px-4 text-slate-800">{t.description}</td>
                  <td className={`py-2.5 px-4 text-right font-mono-num font-medium ${t.type.includes('Deposit') || t.type.includes('In') ? 'text-emerald-700' : 'text-slate-900'}`}>
                    {formatSar(t.amount)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-num">{formatSar(t.balanceAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Bank Account Modal */}
      <Modal open={showAcctModal} onClose={() => setShowAcctModal(false)} title="Register Hotel Bank Account" subtitle="Only masked account references are stored. Banking credentials are never collected or saved." maxWidth="max-w-lg">
        <form onSubmit={handleAddAccount} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Bank Name</label>
              <input type="text" required placeholder="e.g., Saudi National Bank (SNB)" value={acctForm.bankName} onChange={(e) => setAcctForm({ ...acctForm, bankName: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Account Title</label>
              <input type="text" required placeholder="e.g., Payroll Escrow SAR" value={acctForm.accountName} onChange={(e) => setAcctForm({ ...acctForm, accountName: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Last 4 IBAN Digits</label>
              <input type="text" maxLength={4} required placeholder="4821" value={acctForm.last4Digits} onChange={(e) => setAcctForm({ ...acctForm, last4Digits: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Linked GL Asset Account</label>
              <select required value={acctForm.accountId} onChange={(e) => setAcctForm({ ...acctForm, accountId: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                <option value="">Select GL Account...</option>
                {glAccounts.filter((a) => a.accountType === 'Asset').map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button type="button" onClick={() => setShowAcctModal(false)} className="rounded-lg border border-slate-200 px-3 py-2">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white">Save Bank Account</button>
          </div>
        </form>
      </Modal>

      {/* Bank Transaction / Transfer Modal */}
      <Modal open={showTxModal} onClose={() => setShowTxModal(false)} title="Record Bank Deposit, Withdrawal, or Transfer">
        <form onSubmit={handleRecordTx} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Source Bank Account</label>
              <select value={txForm.bankAccountId} onChange={(e) => setTxForm({ ...txForm, bankAccountId: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountName}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Transaction Type</label>
              <select value={txForm.type} onChange={(e) => setTxForm({ ...txForm, type: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                <option value="Deposit">Deposit</option>
                <option value="Withdrawal">Withdrawal</option>
                <option value="Transfer">Inter-Bank Transfer</option>
              </select>
            </div>
          </div>

          {txForm.type === 'Transfer' ? (
            <div>
              <label className="block font-medium text-slate-700 mb-1">Destination Bank Account</label>
              <select required value={txForm.targetBankAccountId} onChange={(e) => setTxForm({ ...txForm, targetBankAccountId: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                <option value="">Select Destination Bank...</option>
                {bankAccounts.filter((b) => String(b.id) !== txForm.bankAccountId).map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountName}</option>)}
              </select>
            </div>
          ) : (
            <div>
              <label className="block font-medium text-slate-700 mb-1">Offset GL Account</label>
              <select required value={txForm.offsetAccountId} onChange={(e) => setTxForm({ ...txForm, offsetAccountId: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                <option value="">Select GL Account...</option>
                {glAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
              </select>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Date</label>
              <input type="date" required value={txForm.transactionDate} onChange={(e) => setTxForm({ ...txForm, transactionDate: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Amount (SAR)</label>
              <input type="number" step="0.01" min="0.01" required value={txForm.amount} onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Reference</label>
              <input type="text" value={txForm.referenceNumber} onChange={(e) => setTxForm({ ...txForm, referenceNumber: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Description</label>
            <input type="text" required value={txForm.description} onChange={(e) => setTxForm({ ...txForm, description: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
            <button type="button" onClick={() => setShowTxModal(false)} className="rounded-lg border border-slate-200 px-3 py-2">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white">Post Transaction</button>
          </div>
        </form>
      </Modal>

      {/* Bank Statement Reconciliation Modal */}
      <Modal open={showRecModal} onClose={() => setShowRecModal(false)} title="Save Bank Statement Reconciliation" maxWidth="max-w-md">
        <form onSubmit={handleSaveRec} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Bank Account</label>
            <select value={recForm.bankAccountId} onChange={(e) => setRecForm({ ...recForm, bankAccountId: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
              {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName} · {b.accountName}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Statement Date</label>
            <input type="date" required value={recForm.statementDate} onChange={(e) => setRecForm({ ...recForm, statementDate: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Bank Statement Closing Balance (SAR)</label>
            <input type="number" step="0.01" required value={recForm.statementClosingBalance} onChange={(e) => setRecForm({ ...recForm, statementClosingBalance: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Notes</label>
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
