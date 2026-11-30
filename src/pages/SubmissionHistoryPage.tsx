import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle, Eye, RefreshCw, Send } from 'lucide-react';
import { apiFetch } from '../lib/apiClient.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { EmptyState, Modal, NoticeBanner, PageHeader, StatusText } from '../components/ui/Primitives.tsx';

export const SubmissionHistoryPage: React.FC<{ onNavigate: (tab: string) => void }> = ({ onNavigate }) => {
  const { hasPermission } = useAuth();
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [inspectItem, setInspectItem] = useState<any | null>(null);

  const loadSubmissions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ submissions: any[] }>('/api/ministry/submissions');
      setSubmissions(res.submissions);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSubmissions();
  }, [loadSubmissions]);

  const handleValidate = async (id: number) => {
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ submission: any; validationErrors: string[] }>(`/api/ministry/submissions/${id}/validate`, {
        method: 'POST',
      });
      if (res.validationErrors.length > 0) {
        setError(`Validation findings: ${res.validationErrors.join(' ')}`);
      } else {
        setMessage(`Submission ${res.submission.submissionCode} passed internal validation.`);
      }
      await loadSubmissions();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSubmit = async (id: number) => {
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/ministry/submissions/${id}/submit`, { method: 'POST' });
      setMessage('Submission transmitted.');
      await loadSubmissions();
    } catch (err: any) {
      setError(err.message);
      await loadSubmissions();
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Ministry Submission History"
        subtitle="Track NTMP financial reporting packages, validation status, API responses, and retry states."
        actions={
          <button
            type="button"
            onClick={() => onNavigate('ministry')}
            className="rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
          >
            Prepare New Submission
          </button>
        }
      />

      {message && <NoticeBanner tone="success">{message}</NoticeBanner>}
      {error && <NoticeBanner tone="error">{error}</NoticeBanner>}

      {loading ? (
        <div className="h-48 rounded-lg border border-slate-200 bg-white animate-pulse" />
      ) : submissions.length === 0 ? (
        <EmptyState
          title="No Ministry Submissions Prepared"
          description="Prepare a financial summary or General Ledger package in Ministry Integration to validate internal readiness."
          action={
            <button type="button" onClick={() => onNavigate('ministry')} className="rounded-lg bg-[#0B162C] px-4 py-2 text-xs font-medium text-white">
              Go to Ministry Integration
            </button>
          }
        />
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Submission ID</th>
                  <th className="py-2.5 px-4 font-medium">Period</th>
                  <th className="py-2.5 px-4 font-medium">Data Type</th>
                  <th className="py-2.5 px-4 font-medium">Env</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Retries</th>
                  <th className="py-2.5 px-4 font-medium">Prepared By</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {submissions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900">{s.submissionCode}</td>
                    <td className="py-2.5 px-4 font-mono-num">{s.reportingPeriod}</td>
                    <td className="py-2.5 px-4">{s.dataType}</td>
                    <td className="py-2.5 px-4 text-slate-600">{s.environment}</td>
                    <td className="py-2.5 px-4">
                      <StatusText status={s.status} />
                      {s.errorDetails && <div className="text-[11px] text-rose-700 mt-0.5 max-w-xs truncate" title={s.errorDetails}>{s.errorDetails}</div>}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num">{s.retryCount}</td>
                    <td className="py-2.5 px-4 text-slate-600">{s.submittedByName}</td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button type="button" onClick={() => setInspectItem(s)} className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900">
                          <Eye className="w-3.5 h-3.5" /> Payload
                        </button>
                        {hasPermission('ministry.submit') && ['Draft', 'Ready for validation'].includes(s.status) && (
                          <button type="button" onClick={() => handleValidate(s.id)} className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium">
                            <CheckCircle className="w-3.5 h-3.5" /> Validate
                          </button>
                        )}
                        {hasPermission('ministry.submit') && ['Validated', 'Pending submission', 'Failed'].includes(s.status) && (
                          <button type="button" onClick={() => handleSubmit(s.id)} className="inline-flex items-center gap-1 text-[#0B162C] hover:underline font-medium">
                            {s.status === 'Failed' ? <RefreshCw className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />} Submit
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
      )}

      <Modal open={Boolean(inspectItem)} onClose={() => setInspectItem(null)} title={`Submission ${inspectItem?.submissionCode ?? ''}`} maxWidth="max-w-2xl">
        {inspectItem && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <span className="text-slate-500">Idempotency Key: <code className="font-mono-num">{inspectItem.idempotencyKey}</code></span>
              <StatusText status={inspectItem.status} />
            </div>
            {inspectItem.errorDetails && (
              <NoticeBanner tone="warning">{inspectItem.errorDetails}</NoticeBanner>
            )}
            <div>
              <div className="font-semibold text-slate-800 mb-1">Prepared Financial Payload Preview</div>
              <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 overflow-x-auto text-[11px] font-mono-num">
                {JSON.stringify(inspectItem.payloadPreview, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
