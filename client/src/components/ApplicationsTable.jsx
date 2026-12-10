import { useNavigate } from 'react-router-dom';
import { PipelineStageBadge, Avatar } from './Badges';
import { daysSince, daysLabel, formatDate, timeAgo } from '../lib/format';
import { isActive } from '../lib/stages';

/**
 * Candidate rows. Clicking a row opens the candidate; checkboxes (recruiters)
 * select without navigating.
 */
export default function ApplicationsTable({ rows, selectable = false, selected, onToggle, onTogglePage, showOpening = true }) {
  const navigate = useNavigate();
  const pageIds = rows.map((r) => r.id);
  const allOnPage = selectable && pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const someOnPage = selectable && pageIds.some((id) => selected.has(id));

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-200 text-left text-xs font-medium text-zinc-500">
            {selectable && (
              <th className="w-10 py-2.5 pl-4">
                <input
                  type="checkbox"
                  className="size-4 rounded border-zinc-300 accent-zinc-900"
                  checked={allOnPage}
                  ref={(el) => el && (el.indeterminate = someOnPage && !allOnPage)}
                  onChange={() => onTogglePage(pageIds, !allOnPage)}
                  aria-label="Select all on this page"
                />
              </th>
            )}
            <th className="px-4 py-2.5 font-medium">Candidate</th>
            {showOpening && <th className="hidden px-4 py-2.5 font-medium sm:table-cell">Job opening</th>}
            <th className="px-4 py-2.5 font-medium">Stage</th>
            <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Source</th>
            <th className="hidden px-4 py-2.5 font-medium md:table-cell">Panel</th>
            <th className="hidden px-4 py-2.5 font-medium whitespace-nowrap sm:table-cell">Applied</th>
            <th className="hidden px-4 py-2.5 font-medium whitespace-nowrap sm:table-cell">Updated</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {rows.map((a) => {
            const inStage = daysSince(a.stageEnteredAt);
            const stalled = isActive(a.currentStage) && inStage > 10;
            const isSelected = selectable && selected.has(a.id);
            return (
              <tr
                key={a.id}
                onClick={() => navigate(`/applications/${a.id}`)}
                className={`cursor-pointer transition-colors ${isSelected ? 'bg-indigo-50/60' : 'hover:bg-zinc-50'}`}
              >
                {selectable && (
                  <td className="py-3 pl-4" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      className="size-4 rounded border-zinc-300 accent-zinc-900"
                      checked={isSelected}
                      onChange={() => onToggle(a)}
                      aria-label={`Select ${a.candidateName}`}
                    />
                  </td>
                )}
                <td className="px-4 py-3">
                  <a href={`/applications/${a.id}`} onClick={(e) => e.preventDefault()} className="font-medium text-zinc-900 hover:underline" tabIndex={-1}>
                    {a.candidateName}
                  </a>
                  <p className="text-xs text-zinc-500">{a.candidateEmail}</p>
                  {showOpening && <p className="mt-0.5 text-xs text-zinc-400 sm:hidden">{a.jobOpening.title}</p>}
                </td>
                {showOpening && (
                  <td className="hidden px-4 py-3 sm:table-cell">
                    <p className="max-w-56 truncate text-zinc-700">{a.jobOpening.title}</p>
                    <p className="text-xs text-zinc-400">
                      {a.jobOpening.department}
                      {a.jobOpening.isArchived && ' · archived'}
                    </p>
                  </td>
                )}
                <td className="px-4 py-3">
                  <PipelineStageBadge stage={a.currentStage} />
                  <p className={`mt-1 text-xs ${stalled ? 'font-medium text-amber-700' : 'text-zinc-400'}`}>
                    {stalled && '⚠ '}
                    {daysLabel(inStage)} in stage
                  </p>
                </td>
                <td className="hidden px-4 py-3 text-zinc-600 lg:table-cell">{a.source}</td>
                <td className="hidden px-4 py-3 md:table-cell">
                  {a.interviewers.length ? (
                    <div className="flex -space-x-1.5">
                      {a.interviewers.slice(0, 3).map((i) => (
                        <span key={i.id} className="rounded-full ring-2 ring-white">
                          <Avatar name={i.name} />
                        </span>
                      ))}
                      {a.interviewers.length > 3 && <span className="pl-2.5 text-xs text-zinc-500">+{a.interviewers.length - 3}</span>}
                    </div>
                  ) : (
                    <span className="text-xs text-zinc-400">—</span>
                  )}
                </td>
                <td className="hidden px-4 py-3 whitespace-nowrap text-zinc-600 sm:table-cell">{formatDate(a.createdAt)}</td>
                <td className="hidden px-4 py-3 whitespace-nowrap text-zinc-500 sm:table-cell">{timeAgo(a.updatedAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({ page, totalPages, total, limit, onPage }) {
  const from = total === 0 ? 0 : (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 px-4 py-3 text-sm">
      <p className="text-zinc-500">
        Showing <span className="font-medium text-zinc-900 tabular-nums">{from}–{to}</span> of{' '}
        <span className="font-medium text-zinc-900 tabular-nums">{total}</span> {total === 1 ? 'match' : 'matches'}
      </p>
      <div className="flex items-center gap-1">
        <button
          className="h-8 rounded-md px-2.5 text-zinc-600 ring-1 ring-zinc-200 hover:bg-zinc-50 disabled:text-zinc-300 disabled:hover:bg-transparent"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          ← Prev
        </button>
        <span className="px-2 text-zinc-500 tabular-nums">
          {totalPages ? page : 0} / {totalPages}
        </span>
        <button
          className="h-8 rounded-md px-2.5 text-zinc-600 ring-1 ring-zinc-200 hover:bg-zinc-50 disabled:text-zinc-300 disabled:hover:bg-transparent"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          Next →
        </button>
      </div>
    </div>
  );
}
