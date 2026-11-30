import React, { useCallback, useEffect, useState } from 'react';
import { Eye, Search } from 'lucide-react';
import { apiFetch } from '../lib/apiClient.ts';
import { Modal, NoticeBanner, PageHeader } from '../components/ui/Primitives.tsx';

export const AuditLogsPage: React.FC = () => {
  const [logs, setLogs] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [recordType, setRecordType] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<any | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (recordType) qs.set('recordType', recordType);
      const res = await apiFetch<{ logs: any[] }>(`/api/audit-logs?${qs.toString()}`);
      setLogs(res.logs);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [search, recordType]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Immutable Audit Logs"
        subtitle="Append-only record of financial postings, approvals, reversals, user permission updates, report exports, and Ministry actions."
      />

      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-3.5 text-xs">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search action, user, email, record ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-md border border-slate-200 pl-8 pr-3 py-1.5"
          />
        </div>
        <select value={recordType} onChange={(e) => setRecordType(e.target.value)} className="rounded-md border border-slate-200 px-3 py-1.5 bg-white">
          <option value="">All Record Types</option>
          <option value="revenue">Revenue</option>
          <option value="expense">Expense</option>
          <option value="journal_entry">Journal Entry</option>
          <option value="account">Chart of Accounts</option>
          <option value="cash_reconciliation">Cash Reconciliation</option>
          <option value="bank_reconciliation">Bank Reconciliation</option>
          <option value="report">Financial Report</option>
          <option value="ministry_api_config">Ministry API Config</option>
          <option value="ministry_submission">Ministry Submission</option>
          <option value="user">User &amp; RBAC</option>
          <option value="backup">Backup</option>
        </select>
      </div>

      {loading ? (
        <div className="h-48 rounded-lg border border-slate-200 bg-white animate-pulse" />
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Timestamp (UTC/Riyadh)</th>
                  <th className="py-2.5 px-4 font-medium">User</th>
                  <th className="py-2.5 px-4 font-medium">Action</th>
                  <th className="py-2.5 px-4 font-medium">Record</th>
                  <th className="py-2.5 px-4 font-medium">IP Address</th>
                  <th className="py-2.5 px-4 font-medium text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono-num text-slate-600 whitespace-nowrap">
                      {new Date(l.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Riyadh' })}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{l.userName || 'System'}</div>
                      <div className="text-[11px] text-slate-500">{l.userEmail}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono-num font-medium text-slate-800">{l.action}</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {l.recordType} · <span className="font-mono-num">{l.recordId}</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-500">{l.ipAddress || '—'}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button type="button" onClick={() => setSelectedLog(l)} className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900">
                        <Eye className="w-3.5 h-3.5" /> Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={Boolean(selectedLog)} onClose={() => setSelectedLog(null)} title={`Audit Record #${selectedLog?.id ?? ''}`}>
        {selectedLog && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-2 border-b border-slate-100 pb-3">
              <div><span className="text-slate-500">Action:</span> <span className="font-mono-num font-semibold">{selectedLog.action}</span></div>
              <div><span className="text-slate-500">User:</span> <span>{selectedLog.userName} ({selectedLog.userEmail})</span></div>
              <div><span className="text-slate-500">Record:</span> <span className="font-mono-num">{selectedLog.recordType} #{selectedLog.recordId}</span></div>
              <div><span className="text-slate-500">IP:</span> <span className="font-mono-num">{selectedLog.ipAddress}</span></div>
            </div>
            {selectedLog.previousValues && (
              <div>
                <div className="font-semibold text-slate-700 mb-1">Previous Values</div>
                <pre className="rounded bg-slate-100 p-3 overflow-x-auto font-mono-num text-[11px]">{JSON.stringify(selectedLog.previousValues, null, 2)}</pre>
              </div>
            )}
            {selectedLog.newValues && (
              <div>
                <div className="font-semibold text-slate-700 mb-1">New Values</div>
                <pre className="rounded bg-slate-950 text-slate-100 p-3 overflow-x-auto font-mono-num text-[11px]">{JSON.stringify(selectedLog.newValues, null, 2)}</pre>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
