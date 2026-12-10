/**
 * Dashboard visuals, drawn with plain HTML/CSS (no chart library).
 *
 * WeeklyChart follows the dataviz method: one series → one colour and no
 * legend; thin bars with 4px rounded tops anchored to the baseline and a gap
 * between bars; recessive gridlines; every bar is a focusable hit target with a
 * tooltip (value first, label second); an sr-only table carries the same data.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { STAGES, STAGE_LABEL, STAGE_STYLE } from '../lib/stages';

function niceMax(value) {
  if (value <= 4) return 4;
  const step = Math.pow(10, Math.floor(Math.log10(value)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= value) return m * step;
  return 10 * step;
}

const shortDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function WeeklyChart({ weeks }) {
  const [hover, setHover] = useState(null);
  const max = niceMax(Math.max(...weeks.map((w) => w.count), 1));
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const total = weeks.reduce((s, w) => s + w.count, 0);

  return (
    <div>
      <p className="mb-4 text-xs text-zinc-500">
        <span className="font-semibold text-zinc-900 tabular-nums">{total}</span> applications in 12 weeks · weeks start Monday (UTC)
      </p>
      <div className="flex gap-2">
        {/* y-axis */}
        <div className="relative h-48 w-6 shrink-0 text-right text-[11px] text-zinc-400 tabular-nums" aria-hidden>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0" style={{ bottom: `${(t / max) * 100}%`, transform: 'translateY(50%)' }}>
              {Number.isInteger(t) ? t : ''}
            </span>
          ))}
        </div>
        <div className="flex-1">
          <div className="relative h-48">
            {ticks.map((t) => (
              <div key={t} className={`absolute inset-x-0 border-t ${t === 0 ? 'border-zinc-300' : 'border-dashed border-zinc-100'}`} style={{ bottom: `${(t / max) * 100}%` }} aria-hidden />
            ))}
            <div className="absolute inset-0 flex items-end gap-[2px]">
              {weeks.map((w, i) => (
                <button
                  key={w.weekStart}
                  type="button"
                  className="group relative flex h-full flex-1 items-end justify-center focus:outline-none"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  aria-label={`Week of ${shortDate(w.weekStart)}: ${w.count} applications`}
                >
                  <span
                    className={`w-full max-w-7 rounded-t bg-chart transition-opacity ${hover !== null && hover !== i ? 'opacity-50' : ''} group-focus-visible:ring-2 group-focus-visible:ring-indigo-500 group-focus-visible:ring-offset-1`}
                    style={{ height: w.count ? `${(w.count / max) * 100}%` : '2px', opacity: w.count ? undefined : 0.35 }}
                  />
                  {hover === i && (
                    <span className="pointer-events-none absolute z-10 mb-1 rounded-md bg-zinc-900 px-2.5 py-1.5 text-left whitespace-nowrap text-white shadow-lg" style={{ bottom: `${(w.count / max) * 100}%` }}>
                      <span className="block text-sm font-semibold tabular-nums">
                        {w.count} {w.count === 1 ? 'application' : 'applications'}
                      </span>
                      <span className="block text-[11px] text-zinc-300">Week of {shortDate(w.weekStart)}</span>
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-2 flex gap-[2px] text-[11px] text-zinc-400" aria-hidden>
            {weeks.map((w, i) => (
              <span key={w.weekStart} className={`flex-1 text-center whitespace-nowrap ${i % 2 ? 'max-sm:invisible' : ''}`}>
                {shortDate(w.weekStart)}
              </span>
            ))}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>Applications received per week</caption>
        <thead>
          <tr>
            <th>Week starting</th>
            <th>Applications</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w.weekStart}>
              <td>{w.weekStart}</td>
              <td>{w.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Horizontal bars, one per stage; every row is labelled so colour is never the only cue. */
export function StageBreakdown({ byStage, linkTo }) {
  const max = Math.max(...STAGES.map((s) => byStage[s] || 0), 1);
  const total = STAGES.reduce((sum, s) => sum + (byStage[s] || 0), 0);
  return (
    <ul className="space-y-3">
      {STAGES.map((stage) => {
        const n = byStage[stage] || 0;
        const row = (
          <>
            <div className="mb-1 flex items-baseline justify-between text-[13px]">
              <span className="flex items-center gap-2 font-medium text-zinc-700">
                <span className={`size-2 rounded-full ${STAGE_STYLE[stage].dot}`} aria-hidden />
                {STAGE_LABEL[stage]}
              </span>
              <span className="text-zinc-500 tabular-nums">
                <span className="font-semibold text-zinc-900">{n}</span>
                <span className="ml-1.5 text-xs">{total ? Math.round((n / total) * 100) : 0}%</span>
              </span>
            </div>
            <div className="h-2 rounded-full bg-zinc-100">
              <div className={`h-2 rounded-full ${STAGE_STYLE[stage].bar}`} style={{ width: `${(n / max) * 100}%`, minWidth: n ? 4 : 0 }} />
            </div>
          </>
        );
        return (
          <li key={stage}>
            {linkTo ? (
              <Link to={linkTo(stage)} className="-mx-2 block rounded-md px-2 py-1 hover:bg-zinc-50">
                {row}
              </Link>
            ) : (
              row
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function OpeningBreakdown({ rows, linkTo }) {
  const max = Math.max(...rows.map((r) => r.count), 1);
  if (!rows.length) return <p className="text-sm text-zinc-500">No openings yet.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => {
        const content = (
          <>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate font-medium text-zinc-700">
                {r.title} <span className="font-normal text-zinc-400">· {r.department}</span>
              </span>
              <span className="shrink-0 text-zinc-500 tabular-nums">
                <span className="font-semibold text-zinc-900">{r.count}</span>
                <span className="ml-1.5 text-xs">{r.activeCount} active</span>
              </span>
            </div>
            <div className="relative h-2 rounded-full bg-zinc-100">
              <div className="absolute h-2 rounded-full bg-chart/30" style={{ width: `${(r.count / max) * 100}%` }} />
              <div className="absolute h-2 rounded-full bg-chart" style={{ width: `${(r.activeCount / max) * 100}%` }} />
            </div>
          </>
        );
        return (
          <li key={r.jobOpeningId}>
            {linkTo ? (
              <Link to={linkTo(r)} className="-mx-2 block rounded-md px-2 py-1 hover:bg-zinc-50">
                {content}
              </Link>
            ) : (
              content
            )}
          </li>
        );
      })}
      <li className="flex items-center gap-4 pt-1 text-xs text-zinc-500">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm bg-chart" aria-hidden /> Active
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-3 rounded-sm bg-chart/30" aria-hidden /> Hired or rejected
        </span>
      </li>
    </ul>
  );
}
