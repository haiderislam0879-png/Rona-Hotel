import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, RefreshCw } from 'lucide-react';
import { apiFetch, formatSar } from '../lib/apiClient.ts';
import { NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

interface DashboardData {
  dateRange: { start: string; end: string; label: string };
  kpis: {
    todayRevenue: number;
    todayExpenses: number;
    todayCashFlow: number;
    mtdRevenue: number;
    mtdExpenses: number;
    mtdNetProfit: number;
    filteredRevenue: number;
    filteredExpenses: number;
    filteredNetProfit: number;
    filteredNetCashFlow: number;
    cashBalance: number;
    bankBalance: number;
  };
  revenueByCategory: { category: string; amount: number }[];
  expenseByCategory: { category: string; amount: number }[];
  monthlyTrends: { month: string; revenue: number; expenses: number; netProfit: number }[];
  pendingSummary: {
    pendingExpensesCount: number;
    draftRevenuesCount: number;
    draftJournalsCount: number;
    items: { id: number; code: string; date: string; description: string; amount: number; status: string }[];
  };
  ministryStatus: {
    environment: string;
    connectionStatus: string;
    isTransmissionEnabled: boolean;
    lastSyncAt: string | null;
    recentSubmissions: any[];
  };
  recentTransactions: {
    id: string;
    code: string;
    date: string;
    type: 'Revenue' | 'Expense';
    category: string;
    description: string;
    totalAmount: number;
    status: string;
    paymentMethod: string;
    isDemoData: boolean;
  }[];
  hasDemoData: boolean;
}

const RANGE_OPTIONS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
  { key: 'last_month', label: 'Last Month' },
  { key: 'year', label: 'This Year' },
  { key: 'custom', label: 'Custom' },
];

export const DashboardPage: React.FC<{ onNavigate: (tab: string) => void }> = ({ onNavigate }) => {
  const [range, setRange] = useState('month');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ range });
      if (range === 'custom' && customStart && customEnd) {
        qs.set('start', customStart);
        qs.set('end', customEnd);
      }
      const res = await apiFetch<DashboardData>(`/api/dashboard?${qs.toString()}`);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [range, customStart, customEnd]);

  useEffect(() => {
    if (range !== 'custom' || (customStart && customEnd)) {
      loadDashboard();
    }
  }, [loadDashboard, range, customStart, customEnd]);

  const maxTrendVal = Math.max(
    1000,
    ...(data?.monthlyTrends.flatMap((m) => [m.revenue, m.expenses]) ?? [1000]),
  );
  const maxRevCat = Math.max(1, ...(data?.revenueByCategory.map((c) => c.amount) ?? [1]));
  const maxExpCat = Math.max(1, ...(data?.expenseByCategory.map((c) => c.amount) ?? [1]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financial Overview"
        subtitle="Hotel Rona · Al Khobar · Live PostgreSQL Double-Entry Ledger (SAR · Asia/Riyadh)"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setRange(opt.key)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    range === opt.key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={loadDashboard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      {range === 'custom' && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Start Date</label>
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">End Date</label>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
        </div>
      )}

      {data?.hasDemoData && (
        <NoticeBanner
          tone="info"
          title="Sample Demonstration Dataset Active"
          action={
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap"
            >
              Manage Demo Data
            </button>
          }
        >
          Sample hotel records are clearly tagged so staff can explore double-entry ledgers, Saudi VAT, and reporting. Clear demo transactions in Settings before entering live Hotel Rona operations.
        </NoticeBanner>
      )}

      {error && <NoticeBanner tone="error" title="Dashboard Error">{error}</NoticeBanner>}

      {loading && !data ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="h-28 rounded-lg border border-slate-200 bg-white animate-pulse p-5" />
          ))}
        </div>
      ) : data ? (
        <>
          {/* Primary Operational & Liquidity KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">Today&apos;s Total Revenue (Excl. VAT)</div>
              <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono-num">
                SAR {formatSar(data.kpis.todayRevenue)}
              </div>
              <div className="mt-2 text-xs text-slate-500">
                Expenses Today: <span className="font-mono-num text-slate-700">SAR {formatSar(data.kpis.todayExpenses)}</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">
                {data.dateRange.label} Net Cash Flow
              </div>
              <div
                className={`mt-2 text-2xl font-semibold font-mono-num ${
                  data.kpis.filteredNetCashFlow >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                SAR {formatSar(data.kpis.filteredNetCashFlow)}
              </div>
              <div className="mt-2 text-xs text-slate-500">
                Today Cash Flow: <span className="font-mono-num text-slate-700">SAR {formatSar(data.kpis.todayCashFlow)}</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">Month-to-Date Revenue / Expenses</div>
              <div className="mt-2 text-xl font-semibold text-slate-900 font-mono-num">
                SAR {formatSar(data.kpis.mtdRevenue)}
              </div>
              <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                <span>Exp: <span className="font-mono-num text-slate-700">{formatSar(data.kpis.mtdExpenses)}</span></span>
                <span aria-hidden="true">·</span>
                <span className={data.kpis.mtdNetProfit >= 0 ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'}>
                  Net: {formatSar(data.kpis.mtdNetProfit)}
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="text-xs font-medium text-slate-500">Cash &amp; Bank Balances</div>
              <div className="mt-2 text-xl font-semibold text-slate-900 font-mono-num">
                SAR {formatSar(data.kpis.cashBalance + data.kpis.bankBalance)}
              </div>
              <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                <span>Cash: <span className="font-mono-num text-slate-700">{formatSar(data.kpis.cashBalance)}</span></span>
                <span aria-hidden="true">·</span>
                <span>Bank: <span className="font-mono-num text-slate-700">{formatSar(data.kpis.bankBalance)}</span></span>
              </div>
            </div>
          </div>

          {/* Selected Filter Summary + Net Profit + Ministry Status */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-4 mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">6-Month Financial Trend</h2>
                  <p className="text-xs text-slate-500">Posted revenue vs. expenses (SAR excl. VAT)</p>
                </div>
                <div className="flex items-center gap-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#0B162C]" /> Revenue
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" /> Expenses
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-6 gap-3 items-end h-44 pt-4 border-t border-slate-100">
                {data.monthlyTrends.map((m) => {
                  const revH = Math.max(4, Math.round((m.revenue / maxTrendVal) * 128));
                  const expH = Math.max(4, Math.round((m.expenses / maxTrendVal) * 128));
                  return (
                    <div key={m.month} className="flex flex-col items-center justify-end h-full">
                      <div className="flex items-end gap-1.5 h-32">
                        <div
                          className="w-4 sm:w-5 rounded-t bg-[#0B162C] transition-all"
                          style={{ height: `${revH}px` }}
                          title={`Revenue ${m.month}: SAR ${formatSar(m.revenue)}`}
                        />
                        <div
                          className="w-4 sm:w-5 rounded-t bg-emerald-600/85 transition-all"
                          style={{ height: `${expH}px` }}
                          title={`Expenses ${m.month}: SAR ${formatSar(m.expenses)}`}
                        />
                      </div>
                      <span className="mt-2 text-[11px] font-mono-num text-slate-500">{m.month}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5 flex flex-col justify-between space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Operations &amp; NTMP Readiness</h2>
                <p className="text-xs text-slate-500 mt-0.5">Pending workflow items &amp; Ministry gateway</p>

                <div className="mt-4 divide-y divide-slate-100 text-xs">
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-600">Selected Period Revenue</span>
                    <span className="font-mono-num font-medium text-slate-900">SAR {formatSar(data.kpis.filteredRevenue)}</span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-600">Selected Period Expenses</span>
                    <span className="font-mono-num font-medium text-slate-900">SAR {formatSar(data.kpis.filteredExpenses)}</span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-600">Selected Period Net Profit</span>
                    <span className={`font-mono-num font-semibold ${data.kpis.filteredNetProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      SAR {formatSar(data.kpis.filteredNetProfit)}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-600">Pending Expense Approvals</span>
                    <button
                      type="button"
                      onClick={() => onNavigate('expenses')}
                      className="font-mono-num font-semibold text-amber-700 hover:underline"
                    >
                      {data.pendingSummary.pendingExpensesCount} awaiting action
                    </button>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600">Ministry NTMP ({data.ministryStatus.environment})</span>
                    <StatusText status={data.ministryStatus.connectionStatus} />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('ministry')}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors"
              >
                Open Ministry NTMP Integration
              </button>
            </div>
          </div>

          {/* Revenue by Category & Expense by Category */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-slate-900">Revenue by Category ({data.dateRange.label})</h2>
                <button type="button" onClick={() => onNavigate('revenue')} className="text-xs font-medium text-slate-600 hover:text-slate-900">
                  View Ledger
                </button>
              </div>
              {data.revenueByCategory.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No posted revenue transactions in this period.</p>
              ) : (
                <div className="space-y-3">
                  {data.revenueByCategory.map((item) => (
                    <div key={item.category}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-slate-700 font-medium">{item.category}</span>
                        <span className="font-mono-num text-slate-900">SAR {formatSar(item.amount)}</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-[#0B162C] rounded-full"
                          style={{ width: `${Math.max(3, (item.amount / maxRevCat) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-slate-900">Expenses by Category ({data.dateRange.label})</h2>
                <button type="button" onClick={() => onNavigate('expenses')} className="text-xs font-medium text-slate-600 hover:text-slate-900">
                  Manage Expenses
                </button>
              </div>
              {data.expenseByCategory.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No posted expenses in this period.</p>
              ) : (
                <div className="space-y-3">
                  {data.expenseByCategory.map((item) => (
                    <div key={item.category}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-slate-700 font-medium">{item.category}</span>
                        <span className="font-mono-num text-slate-900">SAR {formatSar(item.amount)}</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 rounded-full"
                          style={{ width: `${Math.max(3, (item.amount / maxExpCat) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Recent Transactions */}
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">Recent Hotel Transactions</h2>
              <span className="text-xs text-slate-500">Latest posted &amp; pending entries</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 font-medium">Reference</th>
                    <th className="py-2.5 px-4 font-medium">Date</th>
                    <th className="py-2.5 px-4 font-medium">Category &amp; Description</th>
                    <th className="py-2.5 px-4 font-medium">Method</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Total (SAR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono-num text-slate-700 whitespace-nowrap">
                        {tx.code}
                        {tx.isDemoData && <span className="ml-1.5 text-[10px] text-slate-400">· Demo</span>}
                      </td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-600 whitespace-nowrap">{tx.date}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{tx.description}</div>
                        <div className="text-[11px] text-slate-500">{tx.type} · {tx.category}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">{tx.paymentMethod}</td>
                      <td className="py-2.5 px-4 whitespace-nowrap"><StatusText status={tx.status} /></td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-medium whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 ${tx.type === 'Revenue' ? 'text-emerald-700' : 'text-slate-900'}`}>
                          {tx.type === 'Revenue' ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5 text-slate-400" />}
                          {formatSar(tx.totalAmount)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};
