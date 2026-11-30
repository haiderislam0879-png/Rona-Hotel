import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Plus } from 'lucide-react';
import { apiFetch, formatSar } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { Modal, NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

const ACCOUNT_TYPES = ['Asset', 'Liability', 'Equity', 'Revenue', 'Expense'];

export const ChartOfAccountsPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const [accounts, setAccounts] = useState<any[]>([]);
  const [typeFilter, setTypeFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState<any | null>(null);
  const [form, setForm] = useState({
    code: '',
    name: '',
    nameAr: '',
    accountType: 'Expense',
    parentAccountId: '',
    description: '',
    ministryMappingCode: '',
    isActive: true,
  });

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ accounts: any[] }>('/api/accounts');
      setAccounts(res.accounts);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const openCreate = () => {
    setEditingAccount(null);
    setForm({ code: '', name: '', nameAr: '', accountType: 'Expense', parentAccountId: '', description: '', ministryMappingCode: '', isActive: true });
    setShowModal(true);
  };

  const openEdit = (acct: any) => {
    setEditingAccount(acct);
    setForm({
      code: acct.code,
      name: acct.name,
      nameAr: acct.nameAr || '',
      accountType: acct.accountType,
      parentAccountId: acct.parentAccountId ? String(acct.parentAccountId) : '',
      description: acct.description || '',
      ministryMappingCode: acct.ministryMappingCode || '',
      isActive: acct.isActive,
    });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (editingAccount) {
        await apiFetch(`/api/accounts/${editingAccount.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.name,
            nameAr: form.nameAr,
            description: form.description,
            ministryMappingCode: form.ministryMappingCode,
            parentAccountId: form.parentAccountId ? Number(form.parentAccountId) : null,
            isActive: form.isActive,
          }),
        });
        setMessage(`Account ${form.code} updated.`);
      } else {
        await apiFetch('/api/accounts', {
          method: 'POST',
          body: JSON.stringify({
            ...form,
            parentAccountId: form.parentAccountId ? Number(form.parentAccountId) : null,
          }),
        });
        setMessage(`Account ${form.code} created.`);
      }
      setShowModal(false);
      await loadAccounts();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const filtered = typeFilter ? accounts.filter((a) => a.accountType === typeFilter) : accounts;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Chart of Accounts"
        subtitle="Configurable hotel accounting structure. Sample accounts are provided as an internal baseline and are not assumed to be Ministry-approved."
        actions={
          hasPermission('accounting.manage') && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Account</span>
            </button>
          )
        }
      />

      {message && <NoticeBanner tone="success">{message}</NoticeBanner>}
      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
        <button
          type="button"
          onClick={() => setTypeFilter('')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md ${!typeFilter ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
        >
          All ({accounts.length})
        </button>
        {ACCOUNT_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTypeFilter(t)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${typeFilter === t ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
          >
            {t}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-48 rounded-lg border border-slate-200 bg-white animate-pulse" />
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Code</th>
                  <th className="py-2.5 px-4 font-medium">Account Name (EN / AR)</th>
                  <th className="py-2.5 px-4 font-medium">Classification</th>
                  <th className="py-2.5 px-4 font-medium">Ministry Map Code</th>
                  <th className="py-2.5 px-4 font-medium text-right">Posted Balance (SAR)</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900 whitespace-nowrap">{a.code}</td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{a.name}</div>
                      {a.nameAr && <div className="text-[11px] text-slate-500" dir="rtl">{a.nameAr}</div>}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {a.accountType} · {a.normalBalance}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-600 whitespace-nowrap">
                      {a.ministryMappingCode || <span className="text-slate-400">Unmapped</span>}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-medium text-slate-900 whitespace-nowrap">
                      {formatSar(a.liveBalance)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <StatusText status={a.isActive ? 'Active' : 'Inactive'} />
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {hasPermission('accounting.manage') && (
                        <button type="button" onClick={() => openEdit(a)} className="p-1 text-slate-500 hover:text-slate-900">
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={showModal} onClose={() => setShowModal(false)} title={editingAccount ? `Edit Account ${editingAccount.code}` : 'Add Chart of Accounts Entry'}>
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Account Code</label>
              <input
                type="text"
                required
                disabled={Boolean(editingAccount)}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num disabled:bg-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Account Type</label>
              <select
                disabled={Boolean(editingAccount)}
                value={form.accountType}
                onChange={(e) => setForm({ ...form, accountType: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white disabled:bg-slate-100"
              >
                {ACCOUNT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Account Name (English)</label>
              <input type="text" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Account Name (Arabic, optional)</label>
              <input type="text" dir="rtl" value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Parent Account (Optional)</label>
              <select value={form.parentAccountId} onChange={(e) => setForm({ ...form, parentAccountId: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                <option value="">None (Top-level)</option>
                {accounts.filter((a) => a.id !== editingAccount?.id).map((a) => (
                  <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Ministry Mapping Code (NTMP)</label>
              <input type="text" placeholder="Enter when verified" value={form.ministryMappingCode} onChange={(e) => setForm({ ...form, ministryMappingCode: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Description</label>
            <input type="text" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-200">
            <label className="inline-flex items-center gap-2 text-slate-700">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
              <span>Active Account</span>
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowModal(false)} className="rounded-lg border border-slate-200 px-3 py-2">Cancel</button>
              <button type="submit" className="rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white">Save Account</button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
};
