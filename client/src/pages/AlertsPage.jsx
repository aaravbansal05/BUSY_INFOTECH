/** Stalled-application alerts (Goal 10, recruiters only). */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { alertsApi } from '../api/endpoints';
import { useApi } from '../hooks/useApi';
import { useAlerts } from '../context/AlertsContext';
import { useToast } from '../context/ToastContext';
import { PageHeader } from '../components/Layout';
import { PipelineStageBadge } from '../components/Badges';
import { Button, Card, EmptyState, ErrorBanner, PageLoader } from '../components/ui';
import { formatDate } from '../lib/format';

export default function AlertsPage() {
  const toast = useToast();
  const { setCount, refresh } = useAlerts();
  const { data, error, loading, reload, setData } = useApi(async () => {
    const res = await alertsApi.list();
    setCount(res.count); // keep the nav badge in step with what's on screen
    return res;
  }, []);
  const [busy, setBusy] = useState(null);

  async function dismiss(alert) {
    setBusy(alert.applicationId);
    try {
      await alertsApi.dismiss(alert.applicationId);
      // Update the list and badge immediately, then confirm with the server.
      const alerts = data.alerts.filter((a) => a.applicationId !== alert.applicationId);
      setData({ ...data, alerts, count: alerts.length });
      setCount(alerts.length);
      toast.success(`Dismissed ${alert.candidateName}. It comes back if they stall again in a later stage.`);
      refresh();
    } catch (err) {
      toast.error(err.message);
      reload();
    } finally {
      setBusy(null);
    }
  }

  if (loading && !data) return <PageLoader />;
  const alerts = data?.alerts || [];

  return (
    <>
      <PageHeader
        title="Stalled alerts"
        subtitle={`Candidates who have spent more than ${data?.thresholdDays ?? 10} days in their current stage. Dismissing silences that stage only.`}
        actions={
          <Button variant="secondary" onClick={reload} loading={loading}>
            Refresh
          </Button>
        }
      />
      <ErrorBanner error={error} onRetry={reload} />

      <Card className="overflow-hidden">
        {alerts.length === 0 ? (
          <EmptyState title="No stalled candidates">Everyone has moved within the last 10 days, or their alerts have been dismissed.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-left text-xs font-medium text-zinc-500">
                  <th className="px-5 py-2.5 font-medium">Candidate</th>
                  <th className="px-4 py-2.5 font-medium">Job opening</th>
                  <th className="px-4 py-2.5 font-medium">Stuck in</th>
                  <th className="px-4 py-2.5 text-right font-medium">Days stalled</th>
                  <th className="hidden px-4 py-2.5 font-medium md:table-cell">Panel</th>
                  <th className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {alerts.map((a) => (
                  <tr key={a.applicationId} className="hover:bg-zinc-50">
                    <td className="px-5 py-3">
                      <Link to={`/applications/${a.applicationId}`} className="font-medium text-zinc-900 hover:underline">
                        {a.candidateName}
                      </Link>
                      <p className="text-xs text-zinc-500">{a.candidateEmail}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Link to={`/openings/${a.jobOpening.id}`} className="text-zinc-700 hover:underline">
                        {a.jobOpening.title}
                      </Link>
                      <p className="text-xs text-zinc-400">{a.jobOpening.department}</p>
                    </td>
                    <td className="px-4 py-3">
                      <PipelineStageBadge stage={a.currentStage} />
                      <p className="mt-1 text-xs text-zinc-400">since {formatDate(a.stageEnteredAt)}</p>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="inline-flex min-w-10 justify-center rounded-md bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 tabular-nums ring-1 ring-amber-200 ring-inset">
                        {a.daysStalled}d
                      </span>
                    </td>
                    <td className="hidden px-4 py-3 text-[13px] text-zinc-600 md:table-cell">{a.interviewers.map((i) => i.name).join(', ') || '—'}</td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <Link to={`/applications/${a.applicationId}`} className="mr-2 text-[13px] font-medium text-zinc-600 hover:text-zinc-900">
                        Open
                      </Link>
                      <Button size="sm" variant="secondary" loading={busy === a.applicationId} onClick={() => dismiss(a)}>
                        Dismiss
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
