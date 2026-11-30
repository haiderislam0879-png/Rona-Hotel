import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileUp, Save, Send, ShieldAlert } from 'lucide-react';
import { apiFetch, getCurrentMonthRiyadh } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

export const MinistryIntegrationPage: React.FC<{ onNavigate: (tab: string) => void }> = ({ onNavigate }) => {
  const { hasPermission } = useAuth();
  const [config, setConfig] = useState<any | null>(null);
  const [stats, setStats] = useState<any | null>(null);
  const [encryptionConfigured, setEncryptionConfigured] = useState(true);
  const [mappings, setMappings] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<'settings' | 'mapping' | 'prepare'>('settings');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [cfgForm, setCfgForm] = useState({
    environment: 'Sandbox',
    apiVersion: 'Pending Official NTMP Specification',
    baseUrl: '',
    clientId: '',
    clientSecret: '',
    apiKey: '',
    authMethod: 'Pending Official Documentation',
    isTransmissionEnabled: false,
    notes: '',
  });

  const [prepPeriod, setPrepPeriod] = useState(getCurrentMonthRiyadh());
  const [prepDataType, setPrepDataType] = useState('Financial Summary');

  const loadData = useCallback(async () => {
    try {
      const [cfgRes, mapRes] = await Promise.all([
        apiFetch<{ config: any; stats: any; encryptionKeyConfigured: boolean }>('/api/ministry/config'),
        apiFetch<{ mappings: any[] }>('/api/ministry/mappings'),
      ]);
      setConfig(cfgRes.config);
      setStats(cfgRes.stats);
      setEncryptionConfigured(cfgRes.encryptionKeyConfigured);
      setMappings(mapRes.mappings);

      if (cfgRes.config) {
        setCfgForm((prev) => ({
          ...prev,
          environment: cfgRes.config.environment,
          apiVersion: cfgRes.config.apiVersion,
          baseUrl: cfgRes.config.baseUrl,
          clientId: cfgRes.config.clientId,
          authMethod: cfgRes.config.authMethod,
          isTransmissionEnabled: cfgRes.config.isTransmissionEnabled,
          notes: cfgRes.config.notes,
        }));
      }
    } catch (err: any) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/ministry/config', {
        method: 'PUT',
        body: JSON.stringify(cfgForm),
      });
      setCfgForm((p) => ({ ...p, clientSecret: '', apiKey: '' }));
      setMessage('Ministry NTMP integration settings saved securely on server.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSaveMapping = async (row: any) => {
    setError(null);
    try {
      await apiFetch(`/api/ministry/mappings/${row.internalAccountId}`, {
        method: 'PUT',
        body: JSON.stringify({
          ministryAccountCode: row.ministryAccountCode,
          ministryAccountName: row.ministryAccountName,
          ministryCategory: row.ministryCategory,
        }),
      });
      setMessage(`Saved mapping for ${row.internalAccountCode} · ${row.internalAccountName}.`);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleExportMappings = () => {
    const payload = mappings.map((m) => ({
      internalAccountCode: m.internalAccountCode,
      internalAccountName: m.internalAccountName,
      internalAccountType: m.internalAccountType,
      ministryAccountCode: m.ministryAccountCode,
      ministryAccountName: m.ministryAccountName,
      ministryCategory: m.ministryCategory,
    }));
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hotel-rona-ntmp-account-mappings.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportMappings = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await apiFetch<{ importedCount: number }>('/api/ministry/mappings/import', {
        method: 'POST',
        body: JSON.stringify({ mappings: parsed }),
      });
      setMessage(`Imported ${res.importedCount} account mappings.`);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Invalid mapping JSON file.');
    }
  };

  const handlePrepareSubmission = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ submission: any }>('/api/ministry/submissions/prepare', {
        method: 'POST',
        body: JSON.stringify({ reportingPeriod: prepPeriod, dataType: prepDataType }),
      });
      setMessage(`Submission package ${res.submission.submissionCode} prepared. Review & validate in Submission History.`);
      onNavigate('submissions');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const mappedCount = mappings.filter((m) => m.mappingStatus !== 'Unmapped').length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Saudi Ministry of Tourism · NTMP Financial API"
        subtitle="Configure official NTMP credentials, map internal accounts to Ministry classifications, and prepare validated financial packages."
      />

      <NoticeBanner tone="warning" title="Strict Official Documentation & Transmission Safeguard">
        No Ministry endpoints, credentials, or submission schemas are fabricated. Live transmission remains disabled until official Saudi Ministry of Tourism Developer Portal credentials, schemas, and sandbox verification are confirmed by hotel management.
      </NoticeBanner>

      {!encryptionConfigured && (
        <NoticeBanner tone="info" title="Encryption Key Notice">
          Configure <code>APP_ENCRYPTION_KEY</code> in your server environment Secrets before storing production NTMP client secrets so encrypted credentials persist across server restarts.
        </NoticeBanner>
      )}

      {message && <NoticeBanner tone="success">{message}</NoticeBanner>}
      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      {/* Integration Status Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Active Environment</div>
          <div className="mt-1 text-base font-semibold text-slate-900">{config?.environment ?? 'Sandbox'}</div>
          <div className="mt-1 text-xs text-slate-500">{config?.apiVersion}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Connection Status</div>
          <div className="mt-2"><StatusText status={config?.connectionStatus ?? 'Awaiting Credentials'} /></div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Chart Mapping Readiness</div>
          <div className="mt-1 text-base font-semibold font-mono-num text-slate-900">{mappedCount} / {mappings.length} Accounts</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Last Submission / Failures</div>
          <div className="mt-1 text-sm font-medium text-slate-900">
            {stats?.lastSubmissionStatus ?? 'None'} · <span className="text-rose-700 font-mono-num">{stats?.failedSubmissions ?? 0} failed</span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
        <button type="button" onClick={() => setActiveTab('settings')} className={`px-3 py-1.5 text-xs font-medium rounded-md ${activeTab === 'settings' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>
          API Settings &amp; Security
        </button>
        <button type="button" onClick={() => setActiveTab('mapping')} className={`px-3 py-1.5 text-xs font-medium rounded-md ${activeTab === 'mapping' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>
          Ministry Account Mapping ({mappedCount}/{mappings.length})
        </button>
        <button type="button" onClick={() => setActiveTab('prepare')} className={`px-3 py-1.5 text-xs font-medium rounded-md ${activeTab === 'prepare' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>
          Prepare Financial Submission
        </button>
      </div>

      {activeTab === 'settings' && (
        <form onSubmit={handleSaveConfig} className="rounded-lg border border-slate-200 bg-white p-6 space-y-4 text-xs max-w-3xl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Environment Mode</label>
              <select
                value={cfgForm.environment}
                onChange={(e) => setCfgForm({ ...cfgForm, environment: e.target.value })}
                disabled={!hasPermission('ministry.configure')}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white"
              >
                <option value="Sandbox">Sandbox Mode (Testing)</option>
                <option value="Production">Production Mode (Live Ministry Gateway)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">API Version</label>
              <input
                type="text"
                value={cfgForm.apiVersion}
                onChange={(e) => setCfgForm({ ...cfgForm, apiVersion: e.target.value })}
                disabled={!hasPermission('ministry.configure')}
                className="w-full rounded-md border border-slate-300 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Official NTMP Base URL (HTTPS only)</label>
              <input
                type="url"
                placeholder="Enter official Ministry Developer Portal URL when issued"
                value={cfgForm.baseUrl}
                onChange={(e) => setCfgForm({ ...cfgForm, baseUrl: e.target.value })}
                disabled={!hasPermission('ministry.configure')}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Authentication Method</label>
              <select
                value={cfgForm.authMethod}
                onChange={(e) => setCfgForm({ ...cfgForm, authMethod: e.target.value })}
                disabled={!hasPermission('ministry.configure')}
                className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white"
              >
                <option value="Pending Official Documentation">Pending Official Documentation</option>
                <option value="OAuth2 Client Credentials">OAuth2 Client Credentials</option>
                <option value="API Key + mTLS">API Key + mTLS</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Client ID</label>
              <input
                type="text"
                value={cfgForm.clientId}
                onChange={(e) => setCfgForm({ ...cfgForm, clientId: e.target.value })}
                disabled={!hasPermission('ministry.configure')}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Client Secret {config?.hasClientSecret ? '(Stored Encrypted)' : ''}
              </label>
              <input
                type="password"
                placeholder={config?.hasClientSecret ? 'Leave blank to keep stored secret' : 'Enter secret'}
                value={cfgForm.clientSecret}
                onChange={(e) => setCfgForm({ ...cfgForm, clientSecret: e.target.value })}
                disabled={!hasPermission('ministry.configure')}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                API Key {config?.hasApiKey ? '(Stored Encrypted)' : ''}
              </label>
              <input
                type="password"
                placeholder={config?.hasApiKey ? 'Leave blank to keep stored key' : 'Enter API key'}
                value={cfgForm.apiKey}
                onChange={(e) => setCfgForm({ ...cfgForm, apiKey: e.target.value })}
                disabled={!hasPermission('ministry.configure')}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Integration &amp; Compliance Notes</label>
            <textarea
              rows={2}
              value={cfgForm.notes}
              onChange={(e) => setCfgForm({ ...cfgForm, notes: e.target.value })}
              disabled={!hasPermission('ministry.configure')}
              className="w-full rounded-md border border-slate-300 px-3 py-2"
            />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-200">
            <label className="inline-flex items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={cfgForm.isTransmissionEnabled}
                onChange={(e) => setCfgForm({ ...cfgForm, isTransmissionEnabled: e.target.checked })}
                disabled={!hasPermission('ministry.configure')}
              />
              <span className="inline-flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                Enable live API transmission (only after Ministry Sandbox sign-off)
              </span>
            </label>
            {hasPermission('ministry.configure') && (
              <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white hover:bg-slate-800">
                <Save className="w-3.5 h-3.5" /> Save Configuration
              </button>
            )}
          </div>
        </form>
      )}

      {activeTab === 'mapping' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600">
              Map Hotel Rona internal accounts to official Ministry of Tourism NTMP financial classifications. No Ministry taxonomy is assumed or hardcoded.
            </p>
            <div className="flex items-center gap-2">
              <button type="button" onClick={handleExportMappings} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <Download className="w-3.5 h-3.5" /> Export Mappings JSON
              </button>
              {hasPermission('ministry.map') && (
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                  <FileUp className="w-3.5 h-3.5" /> Import JSON
                  <input type="file" accept=".json" className="hidden" onChange={handleImportMappings} />
                </label>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Internal Account</th>
                    <th className="py-2.5 px-3 font-medium">Type</th>
                    <th className="py-2.5 px-3 font-medium">Ministry Code</th>
                    <th className="py-2.5 px-3 font-medium">Ministry Account Name</th>
                    <th className="py-2.5 px-3 font-medium">Mapping Status</th>
                    <th className="py-2.5 px-3 font-medium">Validation</th>
                    <th className="py-2.5 px-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {mappings.map((row, idx) => (
                    <tr key={row.internalAccountId}>
                      <td className="py-2 px-3">
                        <span className="font-mono-num font-semibold text-slate-900">{row.internalAccountCode}</span>
                        <span className="ml-1.5 text-slate-700">{row.internalAccountName}</span>
                      </td>
                      <td className="py-2 px-3 text-slate-500">{row.internalAccountType}</td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          placeholder="NTMP Code"
                          value={row.ministryAccountCode}
                          disabled={!hasPermission('ministry.map')}
                          onChange={(e) => {
                            const next = [...mappings];
                            next[idx] = { ...row, ministryAccountCode: e.target.value };
                            setMappings(next);
                          }}
                          className="w-28 rounded border border-slate-200 px-2 py-1 font-mono-num"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          placeholder="Ministry Classification Name"
                          value={row.ministryAccountName}
                          disabled={!hasPermission('ministry.map')}
                          onChange={(e) => {
                            const next = [...mappings];
                            next[idx] = { ...row, ministryAccountName: e.target.value };
                            setMappings(next);
                          }}
                          className="w-56 rounded border border-slate-200 px-2 py-1"
                        />
                      </td>
                      <td className="py-2 px-3"><StatusText status={row.mappingStatus} /></td>
                      <td className="py-2 px-3"><StatusText status={row.validationStatus} /></td>
                      <td className="py-2 px-3 text-right">
                        {hasPermission('ministry.map') && (
                          <button
                            type="button"
                            onClick={() => handleSaveMapping(row)}
                            className="rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Save
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'prepare' && (
        <form onSubmit={handlePrepareSubmission} className="rounded-lg border border-slate-200 bg-white p-6 space-y-4 text-xs max-w-xl">
          <h3 className="text-sm font-semibold text-slate-900">Prepare Financial Data Package for NTMP Review</h3>
          <p className="text-slate-500">
            Aggregates posted General Ledger, Trial Balance, Profit &amp; Loss, and Saudi VAT summaries from PostgreSQL into a verifiable draft payload. Nothing is transmitted externally during preparation.
          </p>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Reporting Period</label>
              <input type="month" required value={prepPeriod} onChange={(e) => setPrepPeriod(e.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Submission Data Type</label>
              <select value={prepDataType} onChange={(e) => setPrepDataType(e.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                <option value="Financial Summary">Financial Summary</option>
                <option value="General Ledger">General Ledger</option>
                <option value="Trial Balance">Trial Balance</option>
                <option value="Revenue & Occupancy">Revenue &amp; Occupancy</option>
              </select>
            </div>
          </div>
          {hasPermission('ministry.submit') && (
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white hover:bg-slate-800">
              <Send className="w-3.5 h-3.5" /> Prepare Submission Package
            </button>
          )}
        </form>
      )}
    </div>
  );
};
