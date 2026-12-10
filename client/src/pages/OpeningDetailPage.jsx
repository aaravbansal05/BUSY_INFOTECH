/** One job opening and its applications (Goal 3), with "Add candidate". */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { applicationsApi, openingsApi } from '../api/endpoints';
import { useApi } from '../hooks/useApi';
import { useToast } from '../context/ToastContext';
import { StatusPill } from '../components/Badges';
import ApplicationsTable, { Pagination } from '../components/ApplicationsTable';
import { ApplicationFormModal, OpeningFormModal } from '../components/FormModals';
import { Button, Card, CardHeader, EmptyState, ErrorBanner, PageLoader, Select, Spinner } from '../components/ui';
import { STAGES, STAGE_LABEL } from '../lib/stages';
import { useOpeningActions } from './OpeningsPage';

export default function OpeningDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const opening = useApi(() => openingsApi.get(id), [id]);
  const [stage, setStage] = useState('');
  const [page, setPage] = useState(1);
  const apps = useApi(() => applicationsApi.list({ jobOpeningId: id, stage, page, limit: 25, sortBy: 'createdAt', sortOrder: 'desc' }), [id, stage, page]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const actions = useOpeningActions(async () => {
    await opening.reload();
  });

  if (opening.loading && !opening.data) return <PageLoader />;
  if (opening.error && !opening.data) {
    return (
      <EmptyState title="Opening not found" action={<Link to="/openings" className="text-sm font-medium text-indigo-600 hover:underline">← Back to openings</Link>}>
        {opening.error.message}
      </EmptyState>
    );
  }

  const o = opening.data.data;
  const canAdd = o.status === 'OPEN' && !o.isArchived;

  return (
    <>
      <Link to="/openings" className="mb-4 inline-flex items-center gap-1 text-[13px] font-medium text-zinc-500 hover:text-zinc-900">
        ← Job openings
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{o.title}</h1>
            <StatusPill status={o.status} />
            {o.isArchived && <StatusPill archived />}
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            {o.department} · {o.applicationCount} {o.applicationCount === 1 ? 'application' : 'applications'}
          </p>
          <p className="mt-3 text-sm whitespace-pre-wrap text-zinc-700">{o.description}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setEditing(true)}>
            Edit
          </Button>
          {!o.isArchived && (
            <Button variant="secondary" loading={actions.busy === `status-${o.id}`} onClick={() => actions.toggleStatus(o)}>
              {o.status === 'OPEN' ? 'Close opening' : 'Reopen'}
            </Button>
          )}
          <Button variant="secondary" loading={actions.busy === `archive-${o.id}`} onClick={() => actions.toggleArchive(o)}>
            {o.isArchived ? 'Restore' : 'Archive'}
          </Button>
          <Button onClick={() => setAdding(true)} disabled={!canAdd} title={canAdd ? undefined : 'Only open, non-archived openings accept new candidates'}>
            + Add candidate
          </Button>
        </div>
      </div>

      {!canAdd && (
        <p className="mb-4 rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-[13px] text-zinc-600">
          This opening is {o.isArchived ? 'archived' : 'closed'}, so it can’t take new candidates. Existing candidates can still move through the pipeline.
        </p>
      )}

      <Card>
        <CardHeader
          title="Applications"
          action={
            <div className="flex items-center gap-2">
              {apps.loading && apps.data && <Spinner className="size-4" />}
              <Select
                className="h-8 w-auto py-1 text-[13px]"
                value={stage}
                onChange={(e) => {
                  setStage(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by stage"
              >
                <option value="">All stages</option>
                {STAGES.map((s) => (
                  <option key={s} value={s}>
                    {STAGE_LABEL[s]}
                  </option>
                ))}
              </Select>
            </div>
          }
        />
        <ErrorBanner error={apps.error} onRetry={apps.reload} />
        {!apps.data ? (
          <div className="flex h-32 items-center justify-center">
            <Spinner />
          </div>
        ) : apps.data.data.length === 0 ? (
          <EmptyState title={stage ? `No candidates in ${STAGE_LABEL[stage]}` : 'No candidates yet'} action={canAdd && !stage && <Button onClick={() => setAdding(true)}>Add the first candidate</Button>} />
        ) : (
          <>
            <ApplicationsTable rows={apps.data.data} showOpening={false} />
            <Pagination page={apps.data.page} totalPages={apps.data.totalPages} total={apps.data.total} limit={apps.data.limit} onPage={setPage} />
          </>
        )}
      </Card>

      <ApplicationFormModal
        open={adding}
        onClose={() => setAdding(false)}
        title={`Add candidate to ${o.title}`}
        submitLabel="Add candidate"
        onSubmit={async (values) => {
          const { data } = await applicationsApi.create({ ...values, jobOpeningId: o.id });
          toast.success(`${data.candidateName} added at Applied.`);
          navigate(`/applications/${data.id}`);
        }}
      />
      <OpeningFormModal
        open={editing}
        onClose={() => setEditing(false)}
        title="Edit job opening"
        submitLabel="Save changes"
        initial={{ title: o.title, department: o.department, description: o.description, status: o.status }}
        onSubmit={async (values) => {
          await openingsApi.update(o.id, values);
          toast.success('Opening updated.');
          opening.reload();
        }}
      />
    </>
  );
}
