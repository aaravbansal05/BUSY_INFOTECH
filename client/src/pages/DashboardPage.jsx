import { Link } from 'react-router-dom';
import { dashboardApi } from '../api/endpoints';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useAlerts } from '../context/AlertsContext';
import { PageHeader } from '../components/Layout';
import { Card, CardHeader, ErrorBanner, PageLoader } from '../components/ui';
import { WeeklyChart, StageBreakdown, OpeningBreakdown } from '../components/Charts';

function Kpi({ label, value, hint, to }) {
  const body = (
    <>
      <p className="text-[13px] font-medium text-zinc-500">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight text-zinc-900 tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-zinc-400">{hint}</p>
    </>
  );
  const cls = 'block rounded-xl border border-zinc-200 bg-white p-5';
  return to ? (
    <Link to={to} className={`${cls} transition hover:border-zinc-300 hover:shadow-sm`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export default function DashboardPage() {
  const { user, isRecruiter } = useAuth();
  const { count: stalled } = useAlerts();
  const { data, error, loading, reload } = useApi(() => dashboardApi.get(), []);

  if (loading && !data) return <PageLoader />;

  const m = data?.metrics;
  return (
    <>
      <PageHeader
        title={`Good to see you, ${user.name.split(' ')[0]}`}
        subtitle={
          isRecruiter
            ? 'Pipeline health across every open role.'
            : 'Numbers for the candidates on your interview panels only.'
        }
      />
      <ErrorBanner error={error} onRetry={reload} />

      {data && (
        <div className="space-y-6">
          {isRecruiter && stalled > 0 && (
            <Link
              to="/alerts"
              className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 hover:bg-amber-100/70"
            >
              <span>
                <span className="mr-2 font-semibold">⚠ {stalled} stalled</span>
                {stalled === 1 ? 'candidate has' : 'candidates have'} sat in the same stage for more than 10 days.
              </span>
              <span className="font-medium">Review →</span>
            </Link>
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Open positions" value={m.openPositions} hint={isRecruiter ? 'Open, not archived' : 'Open roles you interview for'} to={isRecruiter ? '/openings' : undefined} />
            <Kpi label="Active applications" value={m.activeApplications} hint="Applied → Offer" to="/applications" />
            <Kpi label="Interviews this week" value={m.interviewsThisWeek} hint="Entered Interview in last 7 days" to="/applications?stage=INTERVIEW" />
            <Kpi label="Hires this month" value={m.hiresThisMonth} hint="Hired since the 1st (UTC)" to="/applications?stage=HIRED" />
          </div>

          <Card>
            <CardHeader title="Applications received per week" subtitle="Last 12 weeks, including this one" />
            <div className="px-5 py-5">
              <WeeklyChart weeks={data.weeklyTrend} />
            </div>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Applications by stage" subtitle="Click a stage to see those candidates" />
              <div className="px-5 py-4">
                <StageBreakdown byStage={data.byStage} linkTo={(stage) => `/applications?stage=${stage}`} />
              </div>
            </Card>
            <Card>
              <CardHeader title="Applications by job opening" subtitle={isRecruiter ? 'Non-archived openings' : 'Openings with your candidates'} />
              <div className="px-5 py-4">
                <OpeningBreakdown
                  rows={data.byOpening}
                  linkTo={isRecruiter ? (r) => `/openings/${r.jobOpeningId}` : undefined}
                />
              </div>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
