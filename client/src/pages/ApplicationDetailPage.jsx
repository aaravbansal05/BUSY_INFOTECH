/**
 * Candidate detail (Goals 4, 5, 9): header, pipeline controls (recruiters),
 * interview panel, and the immutable timeline with feedback.
 */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { applicationsApi } from '../api/endpoints';
import { useApi } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useAlerts } from '../context/AlertsContext';
import { useToast } from '../context/ToastContext';
import { PipelineStageBadge } from '../components/Badges';
import TimelineFeed, { FeedbackForm } from '../components/TimelineFeed';
import InterviewPanel from '../components/InterviewPanel';
import { ApplicationFormModal } from '../components/FormModals';
import { RejectModal } from '../components/BulkActions';
import { Button, Card, CardHeader, EmptyState, ErrorBanner, PageLoader } from '../components/ui';
import { PIPELINE, STAGE_LABEL, nextStage, isActive } from '../lib/stages';
import { daysSince, daysLabel, formatDate } from '../lib/format';

function StageStepper({ current, previous }) {
  const reached = current === 'REJECTED' ? PIPELINE.indexOf(previous) : PIPELINE.indexOf(current);
  return (
    <ol className="flex items-center gap-1" aria-label="Pipeline progress">
      {PIPELINE.map((stage, i) => {
        const done = i < reached;
        const here = i === reached;
        const rejectedHere = here && current === 'REJECTED';
        return (
          <li key={stage} className="flex flex-1 flex-col gap-1.5">
            <span
              className={`h-1.5 rounded-full ${
                rejectedHere ? 'bg-red-400' : here ? 'bg-zinc-900' : done ? 'bg-zinc-400' : 'bg-zinc-200'
              }`}
            />
            <span className={`text-[11px] ${here ? 'font-semibold text-zinc-900' : 'text-zinc-400'}`} aria-current={here ? 'step' : undefined}>
              {STAGE_LABEL[stage]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function PipelineControls({ app, onAction, busy, ruleMessage, onTrySkip }) {
  const next = nextStage(app.currentStage);
  const rejected = app.currentStage === 'REJECTED';
  const skipTarget = PIPELINE[PIPELINE.indexOf(app.currentStage) + 2];

  return (
    <div className="space-y-4">
      <StageStepper current={app.currentStage} previous={app.previousStage} />

      <div className="flex flex-wrap gap-2">
        {!rejected && (
          <Button onClick={() => onAction('advance')} disabled={!next || !!busy} loading={busy === 'advance'}>
            {next ? `Advance to ${STAGE_LABEL[next]}` : 'Hired: final stage'}
          </Button>
        )}
        {isActive(app.currentStage) && (
          <Button variant="dangerGhost" onClick={() => onAction('reject')} disabled={!!busy}>
            Reject
          </Button>
        )}
        {rejected && (
          <Button variant="success" onClick={() => onAction('reinstate')} disabled={!app.previousStage || !!busy} loading={busy === 'reinstate'}>
            Reinstate to {STAGE_LABEL[app.previousStage] || '—'}
          </Button>
        )}
      </div>

      <div className="rounded-lg bg-zinc-50 px-3.5 py-3 text-xs leading-5 text-zinc-600">
        <p>
          <span className="font-semibold text-zinc-800">Stage rules:</span> candidates advance one stage at a time. Reject is available from any active stage, and
          reinstating returns the candidate to the exact stage they were rejected from. The server enforces every rule.
        </p>
        {skipTarget && !rejected && (
          <button onClick={onTrySkip} disabled={!!busy} className="mt-1.5 font-medium text-indigo-600 hover:underline disabled:text-zinc-400">
            Test an illegal move: skip to {STAGE_LABEL[skipTarget]} →
          </button>
        )}
        {ruleMessage && (
          <p role="alert" className="mt-2 rounded-md border border-red-200 bg-white px-3 py-2 text-[13px] text-red-700">
            <span className="font-semibold">Server refused ({ruleMessage.status}):</span> {ruleMessage.message}
          </p>
        )}
      </div>
    </div>
  );
}

export default function ApplicationDetailPage() {
  const { id } = useParams();
  const { user, isRecruiter } = useAuth();
  const { refresh: refreshAlerts } = useAlerts();
  const toast = useToast();
  const { data, error, loading, reload } = useApi(() => applicationsApi.get(id), [id]);
  const [busy, setBusy] = useState(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [ruleMessage, setRuleMessage] = useState(null);

  if (loading && !data) return <PageLoader />;
  if (error && !data) {
    return (
      <EmptyState
        title={error.status === 403 ? 'You are not on this candidate’s interview panel' : error.status === 404 ? 'Candidate not found' : 'Could not load candidate'}
        action={<Link to="/applications" className="text-sm font-medium text-indigo-600 hover:underline">← Back to candidates</Link>}
      >
        {error.message}
      </EmptyState>
    );
  }

  const app = data.data;

  /** Runs a mutation, shows server errors as toasts (incl. 400 rule violations and 409 conflicts), then reloads. */
  async function mutate(key, fn, successMessage) {
    setBusy(key);
    setRuleMessage(null);
    try {
      await fn();
      if (successMessage) toast.success(successMessage);
      await reload();
      refreshAlerts();
      return true;
    } catch (err) {
      toast.error(err.status === 409 ? `${err.message}` : err.message);
      if (err.status === 409) reload();
      return false;
    } finally {
      setBusy(null);
    }
  }

  function onAction(action) {
    if (action === 'reject') return setRejectOpen(true);
    if (action === 'advance') {
      const to = nextStage(app.currentStage);
      // Sending the expected stage lets the server refuse if someone else moved the candidate first.
      return mutate('advance', () => applicationsApi.advance(app.id, to), `Moved to ${STAGE_LABEL[to]}.`);
    }
    if (action === 'reinstate') {
      return mutate('reinstate', () => applicationsApi.reinstate(app.id), `Reinstated to ${STAGE_LABEL[app.previousStage]}.`);
    }
    return undefined;
  }

  async function trySkip() {
    const target = PIPELINE[PIPELINE.indexOf(app.currentStage) + 2];
    setBusy('skip');
    try {
      await applicationsApi.advance(app.id, target);
      await reload(); // shouldn't happen: the server refuses skips
    } catch (err) {
      setRuleMessage({ status: err.status, message: err.message });
    } finally {
      setBusy(null);
    }
  }

  const inStage = daysSince(app.stageEnteredAt);
  const stalled = isActive(app.currentStage) && inStage > 10;
  const events = app.timelineEvents;
  const feedbackCount = events.filter((e) => e.eventType === 'FEEDBACK').length;

  return (
    <>
      <Link to="/applications" className="mb-4 inline-flex items-center gap-1 text-[13px] font-medium text-zinc-500 hover:text-zinc-900">
        ← Candidates
      </Link>

      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{app.candidateName}</h1>
            <PipelineStageBadge stage={app.currentStage} className="text-[13px]" />
            {stalled && (
              <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200 ring-inset">
                ⚠ Stalled
              </span>
            )}
          </div>
          <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-zinc-500">
            <div>
              <dt className="sr-only">Email</dt>
              <dd>
                <a href={`mailto:${app.candidateEmail}`} className="hover:text-zinc-900 hover:underline">
                  {app.candidateEmail}
                </a>
              </dd>
            </div>
            <div>
              <dt className="inline">Opening: </dt>
              <dd className="inline font-medium text-zinc-700">
                {isRecruiter ? (
                  <Link to={`/openings/${app.jobOpening.id}`} className="hover:underline">
                    {app.jobOpening.title}
                  </Link>
                ) : (
                  app.jobOpening.title
                )}
              </dd>
            </div>
            <div>
              <dt className="inline">Source: </dt>
              <dd className="inline font-medium text-zinc-700">{app.source}</dd>
            </div>
            <div>
              <dt className="inline">In stage: </dt>
              <dd className={`inline font-medium ${stalled ? 'text-amber-700' : 'text-zinc-700'}`}>{daysLabel(inStage)}</dd>
            </div>
            <div>
              <dt className="inline">Applied: </dt>
              <dd className="inline font-medium text-zinc-700">{formatDate(app.createdAt)}</dd>
            </div>
          </dl>
        </div>
        {isRecruiter && (
          <Button variant="secondary" onClick={() => setEditOpen(true)}>
            Edit details
          </Button>
        )}
      </div>

      <ErrorBanner error={error} onRetry={reload} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Timeline */}
        <Card className="order-2 lg:order-1">
          <CardHeader title="Activity & feedback" subtitle={`${events.length} entries · ${feedbackCount} feedback · permanent record, cannot be edited or deleted`} />
          <div className="space-y-6 px-5 py-5">
            <TimelineFeed events={events} />
            <div className="border-t border-zinc-100 pt-5">
              <FeedbackForm
                me={user}
                onSubmit={(comment, rating) => mutate('feedback', () => applicationsApi.addFeedback(app.id, comment, rating), 'Feedback posted.')}
              />
            </div>
          </div>
        </Card>

        {/* Sidebar */}
        <div className="order-1 space-y-6 lg:order-2">
          {isRecruiter && (
            <Card>
              <CardHeader title="Pipeline" />
              <div className="px-5 py-4">
                <PipelineControls app={app} onAction={onAction} busy={busy} ruleMessage={ruleMessage} onTrySkip={trySkip} />
              </div>
            </Card>
          )}

          <Card>
            <CardHeader title="Interview panel" subtitle={`${app.interviewers.length} assigned`} />
            <div className="px-5 py-4">
              <InterviewPanel
                interviewers={app.interviewers}
                canEdit={isRecruiter}
                onAssign={(ids) => mutate('assign', () => applicationsApi.assignInterviewers(app.id, ids), 'Interviewer assigned.')}
                onRemove={(interviewerId) => mutate('remove', () => applicationsApi.unassignInterviewer(app.id, interviewerId), 'Interviewer removed.')}
              />
            </div>
          </Card>

          <Card>
            <CardHeader title="Notes" />
            <p className="px-5 py-4 text-sm whitespace-pre-wrap text-zinc-700">{app.notes || <span className="text-zinc-400">No notes.</span>}</p>
          </Card>
        </div>
      </div>

      {isRecruiter && (
        <>
          <RejectModal
            open={rejectOpen}
            onClose={() => setRejectOpen(false)}
            title={`Reject ${app.candidateName}?`}
            description={`They can be reinstated later, straight back to ${STAGE_LABEL[app.currentStage]}.`}
            busy={busy === 'reject'}
            onConfirm={async (comment) => {
              if (await mutate('reject', () => applicationsApi.reject(app.id, comment), 'Candidate rejected.')) setRejectOpen(false);
            }}
          />
          <ApplicationFormModal
            open={editOpen}
            onClose={() => setEditOpen(false)}
            title="Edit candidate details"
            submitLabel="Save changes"
            initial={{ candidateName: app.candidateName, candidateEmail: app.candidateEmail, source: app.source, notes: app.notes || '' }}
            onSubmit={async (values) => {
              await applicationsApi.update(app.id, values);
              toast.success('Details updated.');
              reload();
            }}
          />
        </>
      )}
    </>
  );
}
