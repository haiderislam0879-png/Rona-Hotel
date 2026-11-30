import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Database, Download, FileCheck, Save, Trash2 } from 'lucide-react';
import { apiFetch, getTodayRiyadh } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

export const SettingsPage: React.FC = () => {
  const { hasPermission, refreshProfile } = useAuth();
  const [settings, setSettings] = useState<any | null>(null);
  const [backups, setBackups] = useState<any[]>([]);
  const [validationResult, setValidationResult] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [form, setForm] = useState({
    hotelName: 'Hotel Rona',
    city: 'Al Khobar',
    vatRegistrationNumber: '',
    ntmpLicenseNumber: '',
    defaultVatRate: '15.00',
    fiscalYearStartMonth: 1,
    languagePreference: 'en',
  });

  const loadData = useCallback(async () => {
    try {
      const sRes = await apiFetch<{ settings: any }>('/api/settings');
      if (sRes.settings) {
        setSettings(sRes.settings);
        setForm({
          hotelName: sRes.settings.hotelName,
          city: sRes.settings.city,
          vatRegistrationNumber: sRes.settings.vatRegistrationNumber || '',
          ntmpLicenseNumber: sRes.settings.ntmpLicenseNumber || '',
          defaultVatRate: sRes.settings.defaultVatRate || '15.00',
          fiscalYearStartMonth: sRes.settings.fiscalYearStartMonth || 1,
          languagePreference: sRes.settings.languagePreference || 'en',
        });
      }
      if (hasPermission('backup.manage')) {
        const bRes = await apiFetch<{ backups: any[] }>('/api/backups');
        setBackups(bRes.backups);
      }
    } catch (err: any) {
      setError(err.message);
    }
  }, [hasPermission]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setMessage('Hotel Rona settings updated.');
      await refreshProfile();
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCreateBackup = async () => {
    setError(null);
    try {
      const res = await apiFetch<{ backup: any; snapshot: any }>('/api/backups/create', { method: 'POST' });
      const blob = new Blob([JSON.stringify(res.snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hotel-rona-backup-${res.backup.backupCode}-${getTodayRiyadh()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage(`Backup ${res.backup.backupCode} created (SHA-256 verified) and downloaded.`);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleValidateBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const snapshot = JSON.parse(text);
      const res = await apiFetch('/api/backups/validate', {
        method: 'POST',
        body: JSON.stringify({ snapshot }),
      });
      setValidationResult(res);
    } catch (err: any) {
      setError(err.message || 'Invalid JSON backup file.');
    }
  };

  const handleClearDemoData = async () => {
    setError(null);
    try {
      await apiFetch('/api/demo-data/clear', { method: 'POST' });
      setMessage('All demonstration transactions have been removed while preserving your Chart of Accounts and settings.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings, Backup & Data Recovery"
        subtitle="Configure Hotel Rona profile, localization architecture (EN/AR RTL-ready), PostgreSQL backups, and demo data cleanup."
      />

      {message && <NoticeBanner tone="success">{message}</NoticeBanner>}
      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Hotel Configuration */}
        <form onSubmit={handleSaveSettings} className="rounded-lg border border-slate-200 bg-white p-6 space-y-4 text-xs">
          <h2 className="text-sm font-semibold text-slate-900">Hotel Rona Profile &amp; Localization</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Hotel Name</label>
              <input type="text" value={form.hotelName} onChange={(e) => setForm({ ...form, hotelName: e.target.value })} disabled={!hasPermission('backup.manage')} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">City</label>
              <input type="text" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} disabled={!hasPermission('backup.manage')} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">VAT Registration Number</label>
              <input type="text" placeholder="300xxxxxxxxx003" value={form.vatRegistrationNumber} onChange={(e) => setForm({ ...form, vatRegistrationNumber: e.target.value })} disabled={!hasPermission('backup.manage')} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Ministry NTMP License Number</label>
              <input type="text" placeholder="NTMP-LIC-..." value={form.ntmpLicenseNumber} onChange={(e) => setForm({ ...form, ntmpLicenseNumber: e.target.value })} disabled={!hasPermission('backup.manage')} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Currency / TZ</label>
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono-num text-slate-700">
                {settings?.currency ?? 'SAR'} · Asia/Riyadh
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Default VAT %</label>
              <input type="number" step="0.01" value={form.defaultVatRate} onChange={(e) => setForm({ ...form, defaultVatRate: e.target.value })} disabled={!hasPermission('backup.manage')} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Language / RTL</label>
              <select value={form.languagePreference} onChange={(e) => setForm({ ...form, languagePreference: e.target.value })} disabled={!hasPermission('backup.manage')} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                <option value="en">English (LTR)</option>
                <option value="ar">Arabic Ready (RTL Preview)</option>
              </select>
            </div>
          </div>

          {hasPermission('backup.manage') && (
            <div className="pt-2 flex justify-end">
              <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white hover:bg-slate-800">
                <Save className="w-3.5 h-3.5" /> Save Settings
              </button>
            </div>
          )}
        </form>

        {/* Backup & Recovery */}
        <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Database Backup &amp; Recovery</h2>
              <p className="text-slate-500 mt-0.5">Cloud SQL PostgreSQL snapshot export with SHA-256 integrity verification.</p>
            </div>
            {hasPermission('backup.manage') && (
              <button type="button" onClick={handleCreateBackup} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-3 py-2 font-medium text-white hover:bg-slate-800 whitespace-nowrap">
                <Download className="w-3.5 h-3.5" /> Create &amp; Download Backup
              </button>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2">
            <div className="font-semibold text-slate-800 flex items-center gap-1.5">
              <FileCheck className="w-4 h-4 text-emerald-700" />
              <span>Verify Backup Snapshot Checksum</span>
            </div>
            <p className="text-slate-600">Select a previously downloaded JSON backup to verify its SHA-256 integrity before restoration.</p>
            <input type="file" accept=".json" onChange={handleValidateBackupFile} className="block text-xs text-slate-600" />
            {validationResult && (
              <div className={`mt-2 rounded border p-2.5 ${validationResult.valid ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'}`}>
                {validationResult.valid ? (
                  <div className="flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="w-4 h-4" />
                    Checksum Verified · {validationResult.recordCounts.accounts} accounts, {validationResult.recordCounts.revenues} revenues, {validationResult.recordCounts.expenses} expenses, {validationResult.recordCounts.journalEntries} journals.
                  </div>
                ) : (
                  <div>Validation failed: {validationResult.error || 'Checksum mismatch'}</div>
                )}
              </div>
            )}
          </div>

          <div className="border-t border-slate-200 pt-4 flex items-center justify-between gap-4">
            <div>
              <div className="font-semibold text-slate-900">Clear Demonstration Transactions</div>
              <div className="text-slate-500">Removes sample demo revenues, expenses, journals, and balances when transitioning to live Hotel Rona operations.</div>
            </div>
            {hasPermission('backup.manage') && (
              <button type="button" onClick={handleClearDemoData} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 font-medium text-rose-700 hover:bg-rose-100 whitespace-nowrap">
                <Trash2 className="w-3.5 h-3.5" /> Clear Demo Data
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Backup Metadata History */}
      {hasPermission('backup.manage') && (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2 text-xs font-semibold text-slate-900">
            <Database className="w-4 h-4 text-slate-500" />
            <span>Backup Audit Metadata</span>
          </div>
          {backups.length === 0 ? (
            <p className="p-4 text-xs text-slate-500">No manual backups created yet. Automated Cloud SQL backups remain managed at infrastructure level.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-4">Backup Code</th>
                    <th className="py-2 px-4">Created At</th>
                    <th className="py-2 px-4">SHA-256 Checksum</th>
                    <th className="py-2 px-4 text-right">Size (KB)</th>
                    <th className="py-2 px-4">Created By</th>
                    <th className="py-2 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {backups.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2 px-4 font-mono-num font-semibold">{b.backupCode}</td>
                      <td className="py-2 px-4 font-mono-num text-slate-600">{new Date(b.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' })}</td>
                      <td className="py-2 px-4 font-mono-num text-slate-500">{b.checksumSha256.slice(0, 16)}...</td>
                      <td className="py-2 px-4 text-right font-mono-num">{(b.sizeBytes / 1024).toFixed(1)}</td>
                      <td className="py-2 px-4">{b.createdByName}</td>
                      <td className="py-2 px-4"><StatusText status={b.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
