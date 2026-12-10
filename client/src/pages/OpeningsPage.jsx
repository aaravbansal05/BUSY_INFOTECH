/** Job openings (Goal 2, recruiters only): create, edit, open/close, archive/restore. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { openingsApi } from '../api/endpoints';
import { useApi } from '../hooks/useApi';
import { useToast } from '../context/ToastContext';
import { useAlerts } from '../context/AlertsContext';
import { PageHeader } from '../components/Layout';
import { StatusPill } from '../components/Badges';
import { OpeningFormModal } from '../components/FormModals';
import { Button, Card, EmptyState, ErrorBanner, PageLoader } from '../components/ui';
import { formatDate } from '../lib/format';

/** Shared by the list and the detail page. */
export function useOpeningActions(onChanged) {
  const toast = useToast();
  const { refresh: refreshAlerts } = useAlerts();
  const [busy, setBusy] = useState(null);

  async function run(key, fn, message) {
    setBusy(key);
    try {
      await fn();
      toast.success(message);
      await onChanged();
      refreshAlerts(); // archiving hides that opening's stalled candidates
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  }

  return {
    busy,
    toggleStatus: (o) =>
      run(`status-${o.id}`, () => openingsApi.update(o.id, { status: o.status === 'OPEN' ? 'CLOSED' : 'OPEN' }), o.status === 'OPEN' ? `Closed “${o.title}”.` : `Reopened “${o.title}”.`),
    toggleArchive: (o) =>
      run(
        `archive-${o.id}`,
        () => (o.isArchived ? openingsApi.restore(o.id) : openingsApi.archive(o.id)),
        o.isArchived ? `Restored “${o.title}”.` : `Archived “${o.title}”. Its applications are kept.`
      ),
  };
}

export default function OpeningsPage() {
  const toast = useToast();
  const [showArchived, setShowArchived] = useState(false);
  const { data, error, loading, reload } = useApi(() => openingsApi.list({ includeArchived: showArchived }), [showArchived]);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const actions = useOpeningActions(reload);

  const openings = data?.data || [];

  return (
    <>
      <PageHeader
        title="Job openings"
        subtitle="Open roles and their pipelines. Archiving hides an opening without deleting its applications."
        actions={
          <>
            <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-zinc-600 select-none hover:bg-zinc-100">
              <input type="checkbox" className="size-4 accent-zinc-900" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              Show archived
            </label>
            <Button onClick={() => setCreating(true)}>+ New opening</Button>
          </>
        }
      />
      <ErrorBanner error={error} onRetry={reload} />

      {loading && !data ? (
        <PageLoader />
      ) : openings.length === 0 ? (
        <Card>
          <EmptyState title="No job openings" action={<Button onClick={() => setCreating(true)}>Create the first opening</Button>}>
            Openings group applications by role.
          </EmptyState>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-zinc-100">
            {openings.map((o) => (
              <li key={o.id} className={`flex flex-wrap items-center gap-4 px-5 py-4 hover:bg-zinc-50 ${o.isArchived ? 'bg-zinc-50/60' : ''}`}>
                <Link to={`/openings/${o.id}`} className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`truncate font-medium ${o.isArchived ? 'text-zinc-500' : 'text-zinc-900'} hover:underline`}>{o.title}</span>
                    <StatusPill status={o.status} />
                    {o.isArchived && <StatusPill archived />}
                  </div>
                  <p className="mt-0.5 text-[13px] text-zinc-500">
                    {o.department} · {o.applicationCount} {o.applicationCount === 1 ? 'application' : 'applications'} · created {formatDate(o.createdAt)}
                  </p>
                </Link>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(o)}>
                    Edit
                  </Button>
                  {!o.isArchived && (
                    <Button size="sm" variant="secondary" loading={actions.busy === `status-${o.id}`} onClick={() => actions.toggleStatus(o)}>
                      {o.status === 'OPEN' ? 'Close' : 'Reopen'}
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" loading={actions.busy === `archive-${o.id}`} onClick={() => actions.toggleArchive(o)}>
                    {o.isArchived ? 'Restore' : 'Archive'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <OpeningFormModal
        open={creating}
        onClose={() => setCreating(false)}
        title="New job opening"
        submitLabel="Create opening"
        onSubmit={async (values) => {
          await openingsApi.create(values);
          toast.success(`Created “${values.title}”.`);
          reload();
        }}
      />
      <OpeningFormModal
        open={!!editing}
        onClose={() => setEditing(null)}
        title="Edit job opening"
        submitLabel="Save changes"
        initial={editing && { title: editing.title, department: editing.department, description: editing.description, status: editing.status }}
        onSubmit={async (values) => {
          await openingsApi.update(editing.id, values);
          toast.success('Opening updated.');
          reload();
        }}
      />
    </>
  );
}
