import React, { useCallback, useEffect, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { apiFetch, downloadAuthenticatedCsv, formatSar, getCurrentMonthRiyadh, getTodayRiyadh } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { Modal, NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

export const VatPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const [summary, setSummary] = useState<any | null>(null);
  const [configs, setConfigs] = useState<any[]>([]);
  const [period, setPeriod] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [showConfigModal, setShowConfigModal] = useState(false);
  const [cfgForm, setCfgForm] = useState({
    code: '',
    name: '',
    ratePercent: '15.00',
    classification: 'Standard Rated',
    appliesTo: 'Both',
    description: '',
  });

  const loadData = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (period) qs.set('period', period);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      const [sumRes, cfgRes] = await Promise.all([
        apiFetch(`/api/vat/summary?${qs.toString()}`),
        apiFetch<{ configs: any[] }>('/api/vat/configs'),
      ]);
      setSummary(sumRes);
      setConfigs(cfgRes.configs);
    } catch (err: any) {
      setError(err.message);
    }
  }, [period, dateFrom, dateTo]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/vat/configs', {
        method: 'POST',
        body: JSON.stringify({ ...cfgForm, ratePercent: Number(cfgForm.ratePercent) }),
      });
      setShowConfigModal(false);
      setCfgForm({ code: '', name: '', ratePercent: '15.00', classification: 'Standard Rated', appliesTo: 'Both', description: '' });
      setMessage('VAT classification added.');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleToggleConfig = async (cfg: any) => {
    try {
      await apiFetch(`/api/vat/configs/${cfg.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !cfg.isActive }),
      });
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleExportCsv = async () => {
    try {
      const qs = new URLSearchParams();
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      await downloadAuthenticatedCsv(`/api/reports/vat-summary/export.csv?${qs.toString()}`, `hotel-rona-vat-${getTodayRiyadh()}.csv`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Saudi VAT Management"
        subtitle="Track taxable revenues, Output VAT, recoverable Input VAT, and configurable tax classifications in SAR."
        actions={
          <>
            <button type="button" onClick={handleExportCsv} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap">
              <Download className="w-3.5 h-3.5" /> Export VAT CSV
            </button>
            {hasPermission('vat.manage') && (
              <button type="button" onClick={() => setShowConfigModal(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap">
                <Plus className="w-3.5 h-3.5" /> Add Tax Rate
              </button>
            )}
          </>
        }
      />

      <NoticeBanner tone="warning" title="Internal VAT Accounting & Reporting Notice">
        This module calculates internal Output VAT, Input VAT, and net VAT positions from posted hotel records using configurable tax rates. It does not claim ZATCA Phase 1/2 Fatoora e-invoicing compliance or produce official ZATCA tax submissions until verified and integrated.
      </NoticeBanner>

      {message && <NoticeBanner tone="success">{message}</NoticeBanner>}
      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-4 text-xs">
        <div>
          <label className="block font-medium text-slate-600 mb-1">Filter by Month</label>
          <input type="month" value={period} onChange={(e) => { setPeriod(e.target.value); setDateFrom(''); setDateTo(''); }} className="rounded-md border border-slate-300 px-3 py-1.5" />
        </div>
        <div>
          <label className="block font-medium text-slate-600 mb-1">From Date</label>
          <input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPeriod(''); }} className="rounded-md border border-slate-300 px-3 py-1.5" />
        </div>
        <div>
          <label className="block font-medium text-slate-600 mb-1">To Date</label>
          <input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPeriod(''); }} className="rounded-md border border-slate-300 px-3 py-1.5" />
        </div>
        <button type="button" onClick={() => { setPeriod(''); setDateFrom(''); setDateTo(''); }} className="rounded-md border border-slate-200 px-3 py-1.5 text-slate-600 hover:bg-slate-50">
          All Periods
        </button>
        <button type="button" onClick={() => { setPeriod(getCurrentMonthRiyadh()); setDateFrom(''); setDateTo(''); }} className="rounded-md border border-slate-200 px-3 py-1.5 text-slate-600 hover:bg-slate-50">
          Current Month
        </button>
      </div>

      {summary && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Taxable Revenue</div>
              <div className="mt-1 text-lg font-semibold font-mono-num">SAR {formatSar(summary.taxableRevenue)}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Output VAT (Sales)</div>
              <div className="mt-1 text-lg font-semibold font-mono-num text-slate-900">SAR {formatSar(summary.outputVat)}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Taxable Expenses</div>
              <div className="mt-1 text-lg font-semibold font-mono-num">SAR {formatSar(summary.taxableExpenses)}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Input VAT (Recoverable)</div>
              <div className="mt-1 text-lg font-semibold font-mono-num text-emerald-700">SAR {formatSar(summary.inputVat)}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Net VAT Payable / (Credit)</div>
              <div className={`mt-1 text-lg font-semibold font-mono-num ${summary.netVatPayable >= 0 ? 'text-slate-900' : 'text-emerald-700'}`}>
                SAR {formatSar(summary.netVatPayable)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Classification Summary */}
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">VAT Summary by Tax Classification</div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-4 font-medium">Classification</th>
                    <th className="py-2 px-4 font-medium text-right">Output VAT</th>
                    <th className="py-2 px-4 font-medium text-right">Input VAT</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.byClassification.map((c: any) => (
                    <tr key={c.classification}>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{c.classification}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num">{formatSar(c.outputVat)}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num">{formatSar(c.inputVat)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Configurable VAT Rates */}
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">Configured VAT Rates &amp; Classifications</div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-4 font-medium">Code / Name</th>
                    <th className="py-2 px-4 font-medium text-right">Rate</th>
                    <th className="py-2 px-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {configs.map((cfg) => (
                    <tr key={cfg.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{cfg.name}</div>
                        <div className="text-[11px] font-mono-num text-slate-500">{cfg.code} · {cfg.classification} · {cfg.appliesTo}</div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold">{cfg.ratePercent}%</td>
                      <td className="py-2.5 px-4">
                        <button type="button" disabled={!hasPermission('vat.manage')} onClick={() => handleToggleConfig(cfg)}>
                          <StatusText status={cfg.isActive ? 'Active' : 'Inactive'} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Itemized VAT Ledger */}
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-900">Itemized VAT Transaction Records</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-4 font-medium">Date</th>
                    <th className="py-2 px-4 font-medium">Direction</th>
                    <th className="py-2 px-4 font-medium">Classification</th>
                    <th className="py-2 px-4 font-medium">Reference</th>
                    <th className="py-2 px-4 font-medium text-right">Rate</th>
                    <th className="py-2 px-4 font-medium text-right">Taxable Amount</th>
                    <th className="py-2 px-4 font-medium text-right">VAT Amount (SAR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.records.map((r: any) => (
                    <tr key={r.id}>
                      <td className="py-2 px-4 font-mono-num">{r.recordDate}</td>
                      <td className="py-2 px-4 font-medium">{r.direction}</td>
                      <td className="py-2 px-4 text-slate-600">{r.taxClassification}</td>
                      <td className="py-2 px-4 font-mono-num text-slate-600">{r.referenceNumber}</td>
                      <td className="py-2 px-4 text-right font-mono-num">{r.vatRate}%</td>
                      <td className="py-2 px-4 text-right font-mono-num">{formatSar(r.taxableAmount)}</td>
                      <td className="py-2 px-4 text-right font-mono-num font-semibold">{formatSar(r.vatAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <Modal open={showConfigModal} onClose={() => setShowConfigModal(false)} title="Add Configurable VAT Rate" maxWidth="max-w-md">
        <form onSubmit={handleCreateConfig} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Code</label>
              <input type="text" required placeholder="VAT-TOURISM-15" value={cfgForm.code} onChange={(e) => setCfgForm({ ...cfgForm, code: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Rate (%)</label>
              <input type="number" step="0.01" min="0" max="100" required value={cfgForm.ratePercent} onChange={(e) => setCfgForm({ ...cfgForm, ratePercent: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono-num" />
            </div>
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Name</label>
            <input type="text" required value={cfgForm.name} onChange={(e) => setCfgForm({ ...cfgForm, name: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Classification</label>
              <select value={cfgForm.classification} onChange={(e) => setCfgForm({ ...cfgForm, classification: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                <option value="Standard Rated">Standard Rated</option>
                <option value="Zero Rated">Zero Rated</option>
                <option value="Exempt">Exempt</option>
                <option value="Out of Scope">Out of Scope</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Applies To</label>
              <select value={cfgForm.appliesTo} onChange={(e) => setCfgForm({ ...cfgForm, appliesTo: e.target.value })} className="w-full rounded-md border border-slate-300 px-3 py-2 bg-white">
                <option value="Both">Both</option>
                <option value="Revenue">Revenue</option>
                <option value="Expense">Expense</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setShowConfigModal(false)} className="rounded-lg border border-slate-200 px-3 py-2">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#0B162C] px-4 py-2 font-medium text-white">Save Tax Rate</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
