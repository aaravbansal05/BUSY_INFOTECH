import { STAGE_LABEL, STAGE_STYLE } from '../lib/stages';

export function PipelineStageBadge({ stage, className = '' }) {
  const style = STAGE_STYLE[stage] || STAGE_STYLE.APPLIED;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${style.badge} ${className}`}
    >
      <span className={`size-1.5 rounded-full ${style.dot}`} aria-hidden />
      {STAGE_LABEL[stage] || stage}
    </span>
  );
}

export function RoleBadge({ role }) {
  const recruiter = role === 'RECRUITER';
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${
        recruiter ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' : 'bg-teal-50 text-teal-700 ring-1 ring-teal-200'
      }`}
    >
      {role}
    </span>
  );
}

export function StatusPill({ status, archived }) {
  if (archived) {
    return <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600 ring-1 ring-zinc-200 ring-inset">Archived</span>;
  }
  return status === 'OPEN' ? (
    <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200 ring-inset">Open</span>
  ) : (
    <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700 ring-1 ring-zinc-300 ring-inset">Closed</span>
  );
}

export function Avatar({ name, size = 'sm' }) {
  const initials = (name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  const cls = size === 'sm' ? 'size-6 text-[10px]' : 'size-8 text-xs';
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-full bg-zinc-200 font-semibold text-zinc-700 ${cls}`} title={name}>
      {initials}
    </span>
  );
}
