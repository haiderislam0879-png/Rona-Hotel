import React, { useCallback, useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { apiFetch, downloadAuthenticatedCsv, formatSar, getTodayRiyadh } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

const REPORT_TYPES = [
  { id: 'pnl', label: 'Profit & Loss Statement' },
  { id: 'trial-balance', label: 'Trial Balance' },
  { id: 'balance-sheet', label: 'Balance Sheet' },
  { id: 'general-ledger', label: 'General Ledger' },
  { id: 'cash-flow', label: 'Cash Flow Report' },
  { id: 'vat-summary', label: 'VAT Summary' },
  { id: 'daily-revenue', label: 'Daily Revenue Report' },
  { id: 'monthly-revenue', label: 'Monthly Revenue Report' },
  { id: 'daily-expense', label: 'Daily Expense Report' },
  { id: 'monthly-expense', label: 'Monthly Expense Report' },
  { id: 'cash-report', label: 'Cash Report' },
  { id: 'bank-report', label: 'Bank Report' },
];

export const ReportsPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const [reportType, setReportType] = useState('pnl');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [accountId, setAccountId] = useState('');
  const [accounts, setAccounts] = useState<any[]>([]);
  const [reportData, setReportData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ accounts: any[] }>('/api/accounts')
      .then((res) => setAccounts(res.accounts))
      .catch(() => {});
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      if (accountId) qs.set('accountId', accountId);
      const res = await apiFetch<{ data: any }>(`/api/reports/${reportType}?${qs.toString()}`);
      setReportData(res.data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [reportType, dateFrom, dateTo, accountId]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleCsvExport = async () => {
    try {
      const qs = new URLSearchParams();
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      if (accountId) qs.set('accountId', accountId);
      await downloadAuthenticatedCsv(`/api/reports/${reportType}/export.csv?${qs.toString()}`, `hotel-rona-${reportType}-${getTodayRiyadh()}.csv`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const applyMonthPreset = (monthStr: string) => {
    if (!monthStr) {
      setDateFrom('');
      setDateTo('');
      return;
    }
    const [y, m] = monthStr.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    setDateFrom(`${monthStr}-01`);
    setDateTo(`${monthStr}-${String(lastDay).padStart(2, '0')}`);
  };

  const applyYearPreset = (yearStr: string) => {
    if (!yearStr) return;
    setDateFrom(`${yearStr}-01-01`);
    setDateTo(`${yearStr}-12-31`);
  };

  const activeTitle = REPORT_TYPES.find((r) => r.id === reportType)?.label ?? 'Financial Report';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Financial Reports"
        subtitle="All financial statements are dynamically computed from posted PostgreSQL accounting records (SAR)."
        actions={
          <div className="flex items-center gap-2 no-print">
            {hasPermission('reports.export') && (
              <>
                <button type="button" onClick={handleCsvExport} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap">
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </button>
                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap">
                  <Printer className="w-3.5 h-3.5" /> Export PDF / Print
                </button>
              </>
            )}
          </div>
        }
      />

      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
        {/* Report Selector */}
        <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1 no-print h-fit">
          <div className="px-2 py-1.5 text-xs font-semibold text-slate-500">Select Statement / Report</div>
          {REPORT_TYPES.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setReportType(r.id)}
              className={`w-full text-left px-3 py-2 rounded-md text-xs font-medium transition-colors ${
                reportType === r.id ? 'bg-[#0B162C] text-white' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        {/* Report Body */}
        <div className="lg:col-span-3 space-y-4">
          <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-4 text-xs no-print">
            <div>
              <label className="block font-medium text-slate-600 mb-1">Month Preset</label>
              <input type="month" onChange={(e) => applyMonthPreset(e.target.value)} className="rounded-md border border-slate-300 px-2.5 py-1.5" />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">Year Preset</label>
              <select onChange={(e) => applyYearPreset(e.target.value)} defaultValue="" className="rounded-md border border-slate-300 px-2.5 py-1.5 bg-white">
                <option value="">Custom</option>
                <option value="2026">2026</option>
                <option value="2025">2025</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">From Date</label>
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="rounded-md border border-slate-300 px-2.5 py-1.5" />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-1">To Date</label>
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="rounded-md border border-slate-300 px-2.5 py-1.5" />
            </div>
            {['trial-balance', 'general-ledger'].includes(reportType) && (
              <div>
                <label className="block font-medium text-slate-600 mb-1">Account Filter</label>
                <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="rounded-md border border-slate-300 px-2.5 py-1.5 bg-white max-w-[200px]">
                  <option value="">All Accounts</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                </select>
              </div>
            )}
            <button type="button" onClick={() => { setDateFrom(''); setDateTo(''); setAccountId(''); }} className="rounded-md border border-slate-200 px-3 py-1.5 text-slate-600 hover:bg-slate-50">
              Reset
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-6">
            <div className="border-b border-slate-200 pb-4 mb-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500">Hotel Rona · Al Khobar, Saudi Arabia</div>
                <h2 className="text-lg font-semibold text-slate-900">{activeTitle}</h2>
                <div className="text-xs text-slate-500 mt-0.5">
                  Period: {dateFrom || 'Inception'} to {dateTo || getTodayRiyadh()} · Currency: SAR
                </div>
              </div>
            </div>

            {loading ? (
              <div className="h-48 animate-pulse bg-slate-50 rounded" />
            ) : !reportData ? null : reportType === 'pnl' ? (
              <div className="space-y-6 text-xs">
                <div>
                  <h3 className="font-semibold text-slate-900 mb-2">Operating Revenue</h3>
                  <table className="w-full">
                    <tbody className="divide-y divide-slate-100">
                      {reportData.revenueItems.map((r: any) => (
                        <tr key={r.accountId}>
                          <td className="py-2 font-mono-num text-slate-500 w-20">{r.code}</td>
                          <td className="py-2 text-slate-800">{r.name}</td>
                          <td className="py-2 text-right font-mono-num">{formatSar(r.amount)}</td>
                        </tr>
                      ))}
                      <tr className="bg-slate-50 font-semibold">
                        <td className="py-2.5 px-2" colSpan={2}>Total Revenue</td>
                        <td className="py-2.5 px-2 text-right font-mono-num">SAR {formatSar(reportData.totalRevenue)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="font-semibold text-slate-900 mb-2">Operating Expenses</h3>
                  <table className="w-full">
                    <tbody className="divide-y divide-slate-100">
                      {reportData.expenseItems.map((e: any) => (
                        <tr key={e.accountId}>
                          <td className="py-2 font-mono-num text-slate-500 w-20">{e.code}</td>
                          <td className="py-2 text-slate-800">{e.name}</td>
                          <td className="py-2 text-right font-mono-num">{formatSar(e.amount)}</td>
                        </tr>
                      ))}
                      <tr className="bg-slate-50 font-semibold">
                        <td className="py-2.5 px-2" colSpan={2}>Total Expenses</td>
                        <td className="py-2.5 px-2 text-right font-mono-num">SAR {formatSar(reportData.totalExpenses)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold">
                  <span>Net Profit / (Loss) · Margin {reportData.profitMarginPercent}%</span>
                  <span className={`font-mono-num ${reportData.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    SAR {formatSar(reportData.netProfit)}
                  </span>
                </div>
              </div>
            ) : reportType === 'trial-balance' ? (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Double-Entry Integrity Check:</span>
                  <StatusText status={reportData.isBalanced ? 'Balanced' : 'Imbalanced'} />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3 font-medium">Code</th>
                        <th className="py-2 px-3 font-medium">Account</th>
                        <th className="py-2 px-3 font-medium">Type</th>
                        <th className="py-2 px-3 font-medium text-right">Period Debit</th>
                        <th className="py-2 px-3 font-medium text-right">Period Credit</th>
                        <th className="py-2 px-3 font-medium text-right">Debit Bal</th>
                        <th className="py-2 px-3 font-medium text-right">Credit Bal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reportData.items.map((i: any) => (
                        <tr key={i.accountId}>
                          <td className="py-2 px-3 font-mono-num">{i.code}</td>
                          <td className="py-2 px-3 text-slate-900">{i.name}</td>
                          <td className="py-2 px-3 text-slate-500">{i.accountType}</td>
                          <td className="py-2 px-3 text-right font-mono-num">{formatSar(i.periodDebit)}</td>
                          <td className="py-2 px-3 text-right font-mono-num">{formatSar(i.periodCredit)}</td>
                          <td className="py-2 px-3 text-right font-mono-num font-medium">{i.debitBalance > 0 ? formatSar(i.debitBalance) : '—'}</td>
                          <td className="py-2 px-3 text-right font-mono-num font-medium">{i.creditBalance > 0 ? formatSar(i.creditBalance) : '—'}</td>
                        </tr>
                      ))}
                      <tr className="bg-slate-50 font-semibold border-t border-slate-300">
                        <td className="py-2.5 px-3" colSpan={3}>Totals (SAR)</td>
                        <td className="py-2.5 px-3 text-right font-mono-num">{formatSar(reportData.totals.periodDebit)}</td>
                        <td className="py-2.5 px-3 text-right font-mono-num">{formatSar(reportData.totals.periodCredit)}</td>
                        <td className="py-2.5 px-3 text-right font-mono-num">{formatSar(reportData.totals.debitBalance)}</td>
                        <td className="py-2.5 px-3 text-right font-mono-num">{formatSar(reportData.totals.creditBalance)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            ) : reportType === 'balance-sheet' ? (
              <div className="space-y-5 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-600">Accounting Equation (Assets = Liabilities + Equity):</span>
                  <StatusText status={reportData.isBalanced ? 'Balanced' : 'Imbalanced'} />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <h3 className="font-semibold text-slate-900 border-b border-slate-200 pb-2 mb-2">Assets</h3>
                    <table className="w-full">
                      <tbody className="divide-y divide-slate-100">
                        {reportData.assets.map((a: any) => (
                          <tr key={a.accountId}>
                            <td className="py-1.5 text-slate-700">{a.code} · {a.name}</td>
                            <td className="py-1.5 text-right font-mono-num">{formatSar(a.balance)}</td>
                          </tr>
                        ))}
                        <tr className="font-semibold bg-slate-50">
                          <td className="py-2 px-2">Total Assets</td>
                          <td className="py-2 px-2 text-right font-mono-num">SAR {formatSar(reportData.totalAssets)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-semibold text-slate-900 border-b border-slate-200 pb-2 mb-2">Liabilities</h3>
                      <table className="w-full">
                        <tbody className="divide-y divide-slate-100">
                          {reportData.liabilities.map((l: any) => (
                            <tr key={l.accountId}>
                              <td className="py-1.5 text-slate-700">{l.code} · {l.name}</td>
                              <td className="py-1.5 text-right font-mono-num">{formatSar(l.balance)}</td>
                            </tr>
                          ))}
                          <tr className="font-semibold bg-slate-50">
                            <td className="py-2 px-2">Total Liabilities</td>
                            <td className="py-2 px-2 text-right font-mono-num">SAR {formatSar(reportData.totalLiabilities)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-900 border-b border-slate-200 pb-2 mb-2">Equity</h3>
                      <table className="w-full">
                        <tbody className="divide-y divide-slate-100">
                          {reportData.equityAccounts.map((eqAcct: any) => (
                            <tr key={eqAcct.accountId}>
                              <td className="py-1.5 text-slate-700">{eqAcct.code} · {eqAcct.name}</td>
                              <td className="py-1.5 text-right font-mono-num">{formatSar(eqAcct.balance)}</td>
                            </tr>
                          ))}
                          <tr>
                            <td className="py-1.5 text-slate-700">Current Period Net Profit</td>
                            <td className="py-1.5 text-right font-mono-num">{formatSar(reportData.currentPeriodNetProfit)}</td>
                          </tr>
                          <tr className="font-semibold bg-slate-50">
                            <td className="py-2 px-2">Total Liabilities &amp; Equity</td>
                            <td className="py-2 px-2 text-right font-mono-num">SAR {formatSar(reportData.totalLiabilitiesAndEquity)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            ) : reportType === 'general-ledger' ? (
              <div className="overflow-x-auto text-xs">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3 font-medium">Date</th>
                      <th className="py-2 px-3 font-medium">Entry #</th>
                      <th className="py-2 px-3 font-medium">Account</th>
                      <th className="py-2 px-3 font-medium">Description</th>
                      <th className="py-2 px-3 font-medium text-right">Debit</th>
                      <th className="py-2 px-3 font-medium text-right">Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reportData.lines.map((l: any) => (
                      <tr key={l.lineId}>
                        <td className="py-2 px-3 font-mono-num whitespace-nowrap">{l.postingDate}</td>
                        <td className="py-2 px-3 font-mono-num whitespace-nowrap">{l.entryNumber}</td>
                        <td className="py-2 px-3 whitespace-nowrap">{l.accountCode} · {l.accountName}</td>
                        <td className="py-2 px-3">{l.description}</td>
                        <td className="py-2 px-3 text-right font-mono-num">{l.debit > 0 ? formatSar(l.debit) : '—'}</td>
                        <td className="py-2 px-3 text-right font-mono-num">{l.credit > 0 ? formatSar(l.credit) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : reportType === 'cash-flow' ? (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-3 gap-4">
                  <div className="rounded border border-slate-200 p-3"><div className="text-slate-500">Total Cash &amp; Bank Inflows</div><div className="font-mono-num text-base font-semibold text-emerald-700">SAR {formatSar(reportData.totalInflows)}</div></div>
                  <div className="rounded border border-slate-200 p-3"><div className="text-slate-500">Total Cash &amp; Bank Outflows</div><div className="font-mono-num text-base font-semibold text-rose-700">SAR {formatSar(reportData.totalOutflows)}</div></div>
                  <div className="rounded border border-slate-200 p-3"><div className="text-slate-500">Net Cash Flow</div><div className="font-mono-num text-base font-semibold">SAR {formatSar(reportData.netCashFlow)}</div></div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-3 font-medium">Flow</th>
                        <th className="py-2 px-3 font-medium">Date</th>
                        <th className="py-2 px-3 font-medium">Account</th>
                        <th className="py-2 px-3 font-medium">Description</th>
                        <th className="py-2 px-3 font-medium text-right">Amount (SAR)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reportData.inflows.map((i: any, idx: number) => (
                        <tr key={`in-${idx}`}>
                          <td className="py-2 px-3 text-emerald-700 font-medium">Inflow</td>
                          <td className="py-2 px-3 font-mono-num">{i.date}</td>
                          <td className="py-2 px-3">{i.accountCode} · {i.accountName}</td>
                          <td className="py-2 px-3">{i.description}</td>
                          <td className="py-2 px-3 text-right font-mono-num">{formatSar(i.amount)}</td>
                        </tr>
                      ))}
                      {reportData.outflows.map((o: any, idx: number) => (
                        <tr key={`out-${idx}`}>
                          <td className="py-2 px-3 text-rose-700 font-medium">Outflow</td>
                          <td className="py-2 px-3 font-mono-num">{o.date}</td>
                          <td className="py-2 px-3">{o.accountCode} · {o.accountName}</td>
                          <td className="py-2 px-3">{o.description}</td>
                          <td className="py-2 px-3 text-right font-mono-num">({formatSar(o.amount)})</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : reportType === 'vat-summary' ? (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-3 gap-4">
                  <div className="rounded border border-slate-200 p-3"><div className="text-slate-500">Output VAT</div><div className="font-mono-num text-base font-semibold">SAR {formatSar(reportData.outputVat)}</div></div>
                  <div className="rounded border border-slate-200 p-3"><div className="text-slate-500">Input VAT</div><div className="font-mono-num text-base font-semibold text-emerald-700">SAR {formatSar(reportData.inputVat)}</div></div>
                  <div className="rounded border border-slate-200 p-3"><div className="text-slate-500">Net VAT Payable</div><div className="font-mono-num text-base font-semibold">SAR {formatSar(reportData.netVatPayable)}</div></div>
                </div>
                <table className="w-full text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Direction</th>
                      <th className="py-2 px-3">Reference</th>
                      <th className="py-2 px-3 text-right">Taxable</th>
                      <th className="py-2 px-3 text-right">VAT</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reportData.records.map((r: any) => (
                      <tr key={r.id}>
                        <td className="py-2 px-3 font-mono-num">{r.recordDate}</td>
                        <td className="py-2 px-3">{r.direction}</td>
                        <td className="py-2 px-3 font-mono-num">{r.referenceNumber}</td>
                        <td className="py-2 px-3 text-right font-mono-num">{formatSar(r.taxableAmount)}</td>
                        <td className="py-2 px-3 text-right font-mono-num font-semibold">{formatSar(r.vatAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : Array.isArray(reportData.rows) ? (
              <div className="overflow-x-auto text-xs">
                {reportData.rows.length === 0 ? (
                  <p className="text-slate-500 py-6 text-center">No records match the selected date filters.</p>
                ) : (
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        {Object.keys(reportData.rows[0]).map((col) => (
                          <th key={col} className="py-2 px-3 font-medium capitalize">{col.replace(/([A-Z])/g, ' $1')}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reportData.rows.map((row: any, idx: number) => (
                        <tr key={idx}>
                          {Object.entries(row).map(([k, v]) => (
                            <td key={k} className={`py-2 px-3 ${typeof v === 'number' ? 'font-mono-num' : ''}`}>
                              {typeof v === 'number' && !k.toLowerCase().includes('count') ? formatSar(v) : String(v ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
