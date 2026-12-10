/**
 * Master candidates list (Goals 5, 6, 7). Filters live in the URL so views are
 * shareable and the dashboard can deep-link (e.g. ?stage=INTERVIEW). All
 * searching, filtering, sorting and paging happens on the server.
 */
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { applicationsApi, openingsApi } from '../api/endpoints';
import { useApi, useDebounce } from '../hooks/useApi';
import { useAuth } from '../context/AuthContext';
import { useAlerts } from '../context/AlertsContext';
import { useToast } from '../context/ToastContext';
import { PageHeader } from '../components/Layout';
import ApplicationsTable, { Pagination } from '../components/ApplicationsTable';
import { BulkActionBar, BulkResultModal, RejectModal } from '../components/BulkActions';
import { Button, Card, EmptyState, ErrorBanner, Input, Select, Spinner } from '../components/ui';
import { STAGES, STAGE_LABEL } from '../lib/stages';

const SORTS = [
  { value: 'createdAt', label: 'Applied date' },
  { value: 'currentStage', label: 'Stage' },
  { value: 'updatedAt', label: 'Last updated' },
];

export default function ApplicationsPage() {
  const { isRecruiter } = useAuth();
  const { refresh: refreshAlerts } = useAlerts();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const searchRef = useRef(null);

  const q = {
    search: params.get('search') || '',
    jobOpeningId: params.get('jobOpeningId') || '',
    stage: params.get('stage') || '',
    source: params.get('source') || '',
    sortBy: params.get('sortBy') || 'createdAt',
    sortOrder: params.get('sortOrder') || 'desc',
    page: Number(params.get('page')) || 1,
    limit: Number(params.get('limit')) || 10,
  };

  // The search box is local state; the URL (and the request) follow after a pause.
  const [searchText, setSearchText] = useState(q.search);
  const debouncedSearch = useDebounce(searchText, 300);

  function update(changes, { resetPage = true } = {}) {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (resetPage) next.delete('page');
    setParams(next, { replace: true });
  }

  useEffect(() => {
    if (debouncedSearch !== q.search) update({ search: debouncedSearch.trim() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch]);

  // "/" jumps to search, like most fast list UIs.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const queryKey = params.toString();
  const list = useApi(() => applicationsApi.list(q), [queryKey]);
  const openings = useApi(() => (isRecruiter ? openingsApi.list() : Promise.resolve({ data: [] })), [isRecruiter]);
  const sources = useApi(() => applicationsApi.sources(), []);

  // Selection survives paging, so recruiters can pick candidates across pages.
  const [selected, setSelected] = useState(() => new Map());
  const [busy, setBusy] = useState(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [result, setResult] = useState(null);

  const toggle = (row) =>
    setSelected((prev) => {
      const next = new Map(prev);
      next.has(row.id) ? next.delete(row.id) : next.set(row.id, row);
      return next;
    });
  const togglePage = (ids, on) =>
    setSelected((prev) => {
      const next = new Map(prev);
      const rows = list.data?.data || [];
      ids.forEach((id) => (on ? next.set(id, rows.find((r) => r.id === id)) : next.delete(id)));
      return next;
    });

  async function runBulk(action, comment) {
    setBusy(action);
    try {
      const res = await applicationsApi.bulk(action, [...selected.keys()], comment);
      setResult(res);
      setSelected(new Map());
      setRejectOpen(false);
      list.reload();
      refreshAlerts();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  }

  async function exportCsv() {
    setBusy('EXPORT');
    try {
      await applicationsApi.exportCsv();
      toast.success('Pipeline snapshot downloaded.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  }

  const hasFilters = q.search || q.jobOpeningId || q.stage || q.source;
  const data = list.data;

  return (
    <>
      <PageHeader
        title="Candidates"
        subtitle={isRecruiter ? 'Every application across non-archived openings.' : 'Candidates whose interview panel you are on.'}
        actions={
          isRecruiter && (
            <Button variant="secondary" onClick={exportCsv} loading={busy === 'EXPORT'}>
              <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                <path d="M10 3v10m0 0-4-4m4 4 4-4M4 16h12" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Export CSV
            </Button>
          )
        }
      />

      <Card>
        {/* Filters: one row above the list they scope */}
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 p-3">
          <div className="relative min-w-56 flex-1">
            <svg viewBox="0 0 20 20" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <circle cx="9" cy="9" r="5.5" />
              <path d="m13.5 13.5 3 3" strokeLinecap="round" />
            </svg>
            <Input
              ref={searchRef}
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search name or email…"
              className="pr-8 pl-9"
              aria-label="Search candidates by name or email"
            />
            <kbd className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded border border-zinc-200 px-1.5 text-[11px] text-zinc-400 sm:block">/</kbd>
          </div>

          {isRecruiter && (
            <Select className="w-auto" value={q.jobOpeningId} onChange={(e) => update({ jobOpeningId: e.target.value })} aria-label="Filter by job opening">
              <option value="">All openings</option>
              {(openings.data?.data || []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title}
                </option>
              ))}
            </Select>
          )}
          <Select className="w-auto" value={q.stage} onChange={(e) => update({ stage: e.target.value })} aria-label="Filter by stage">
            <option value="">All stages</option>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABEL[s]}
              </option>
            ))}
          </Select>
          <Select className="w-auto" value={q.source} onChange={(e) => update({ source: e.target.value })} aria-label="Filter by source">
            <option value="">All sources</option>
            {(sources.data?.data || []).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>

          <div className="flex items-center gap-1">
            <Select className="w-auto" value={q.sortBy} onChange={(e) => update({ sortBy: e.target.value })} aria-label="Sort by">
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  Sort: {s.label}
                </option>
              ))}
            </Select>
            <Button
              variant="secondary"
              className="w-9 px-0"
              onClick={() => update({ sortOrder: q.sortOrder === 'asc' ? 'desc' : 'asc' })}
              aria-label={`Sort order: ${q.sortOrder === 'asc' ? 'ascending' : 'descending'}. Click to flip.`}
              title={q.sortOrder === 'asc' ? 'Ascending' : 'Descending'}
            >
              {q.sortOrder === 'asc' ? '↑' : '↓'}
            </Button>
          </div>

          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchText('');
                update({ search: '', jobOpeningId: '', stage: '', source: '' });
              }}
            >
              Clear filters
            </Button>
          )}
          {list.loading && data && <Spinner className="ml-auto size-4" />}
        </div>

        {list.error && (
          <div className="p-4">
            <ErrorBanner error={list.error} onRetry={list.reload} />
          </div>
        )}

        {!data && list.loading ? (
          <div className="flex h-48 items-center justify-center">
            <Spinner />
          </div>
        ) : data && data.data.length === 0 ? (
          <EmptyState title={hasFilters ? 'No candidates match these filters' : 'No candidates yet'}>
            {hasFilters ? 'Try a different search or clear the filters.' : isRecruiter ? 'Add candidates from a job opening.' : 'You have not been assigned to any interview panels.'}
          </EmptyState>
        ) : (
          data && (
            <div className={list.loading ? 'opacity-60 transition-opacity' : ''}>
              <ApplicationsTable
                rows={data.data}
                selectable={isRecruiter}
                selected={selected}
                onToggle={toggle}
                onTogglePage={togglePage}
              />
              <div className="flex flex-wrap items-center justify-between">
                <div className="flex-1">
                  <Pagination page={data.page} totalPages={data.totalPages} total={data.total} limit={data.limit} onPage={(p) => update({ page: String(p) }, { resetPage: false })} />
                </div>
              </div>
              <div className="flex justify-end border-t border-zinc-100 px-4 py-2">
                <label className="flex items-center gap-2 text-xs text-zinc-500">
                  Rows per page
                  <Select className="h-8 w-auto py-1 text-xs" value={q.limit} onChange={(e) => update({ limit: e.target.value })}>
                    {[10, 25, 50, 100].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
            </div>
          )
        )}
      </Card>

      {isRecruiter && (
        <>
          <div className="h-20" aria-hidden />
          <BulkActionBar
            count={selected.size}
            busy={busy !== 'EXPORT' ? busy : null}
            onAdvance={() => runBulk('ADVANCE')}
            onReject={() => setRejectOpen(true)}
            onClear={() => setSelected(new Map())}
          />
          <RejectModal
            open={rejectOpen}
            onClose={() => setRejectOpen(false)}
            title={`Reject ${selected.size} ${selected.size === 1 ? 'candidate' : 'candidates'}?`}
            description="Each candidate is checked on its own; hired or already-rejected ones are reported back, not rejected."
            busy={busy === 'REJECT'}
            onConfirm={(comment) => runBulk('REJECT', comment)}
          />
          <BulkResultModal result={result} onClose={() => setResult(null)} />
        </>
      )}
    </>
  );
}
