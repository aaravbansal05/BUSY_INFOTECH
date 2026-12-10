/**
 * Immutable activity + feedback timeline (Goal 9). Read-only by design: there
 * are no edit or delete controls, because the server offers no such endpoints.
 */
import { useState } from 'react';
import { PipelineStageBadge, RoleBadge, Avatar } from './Badges';
import { formatDateTime, timeAgo } from '../lib/format';
import { Button, Field, Select, Textarea } from './ui';

const ICONS = {
  CREATED: { bg: 'bg-zinc-100 text-zinc-600', glyph: '+' },
  STAGE_CHANGED: { bg: 'bg-sky-100 text-sky-700', glyph: '→' },
  REJECTED: { bg: 'bg-red-100 text-red-700', glyph: '✕' },
  REINSTATED: { bg: 'bg-emerald-100 text-emerald-700', glyph: '↺' },
  FEEDBACK: { bg: 'bg-violet-100 text-violet-700', glyph: '✎' },
};

function parseFeedback(comment) {
  const m = /^Rating: (\d)\/5\n([\s\S]*)$/.exec(comment || '');
  return m ? { rating: Number(m[1]), text: m[2] } : { rating: null, text: comment };
}

function Stars({ rating }) {
  return (
    <span className="text-amber-500" aria-label={`Rating ${rating} out of 5`}>
      {'★'.repeat(rating)}
      <span className="text-zinc-300">{'★'.repeat(5 - rating)}</span>
    </span>
  );
}

function Summary({ e }) {
  const who = <span className="font-medium text-zinc-900">{e.actor.name}</span>;
  switch (e.eventType) {
    case 'CREATED':
      return <>{who} added the application</>;
    case 'STAGE_CHANGED':
      return (
        <span className="flex flex-wrap items-center gap-1.5">
          {who} moved <PipelineStageBadge stage={e.fromStage} /> <span className="text-zinc-400">→</span> <PipelineStageBadge stage={e.toStage} />
        </span>
      );
    case 'REJECTED':
      return (
        <span className="flex flex-wrap items-center gap-1.5">
          {who} rejected at <PipelineStageBadge stage={e.fromStage} />
        </span>
      );
    case 'REINSTATED':
      return (
        <span className="flex flex-wrap items-center gap-1.5">
          {who} reinstated to <PipelineStageBadge stage={e.toStage} />
        </span>
      );
    case 'FEEDBACK':
      return <>{who} left feedback</>;
    default:
      return <>{who} · {e.eventType}</>;
  }
}

export default function TimelineFeed({ events }) {
  if (!events.length) return <p className="text-sm text-zinc-500">No activity yet.</p>;
  return (
    <ol className="relative">
      {events.map((e, i) => {
        const icon = ICONS[e.eventType] || ICONS.CREATED;
        const fb = e.eventType === 'FEEDBACK' ? parseFeedback(e.comment) : null;
        return (
          <li key={e.id} className="relative flex gap-3 pb-6 last:pb-0">
            {i < events.length - 1 && <span className="absolute top-8 bottom-0 left-[15px] w-px bg-zinc-200" aria-hidden />}
            <span className={`relative flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${icon.bg}`} aria-hidden>
              {icon.glyph}
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-zinc-600">
                <div className="flex flex-wrap items-center gap-2">
                  <Summary e={e} />
                  <RoleBadge role={e.actor.role} />
                </div>
                <time dateTime={e.createdAt} title={formatDateTime(e.createdAt)} className="text-xs whitespace-nowrap text-zinc-400">
                  {timeAgo(e.createdAt)}
                </time>
              </div>
              {fb && (
                <div className="mt-2 rounded-lg border border-zinc-200 bg-white px-3.5 py-3 text-sm text-zinc-800">
                  {fb.rating && (
                    <p className="mb-1">
                      <Stars rating={fb.rating} />
                    </p>
                  )}
                  <p className="whitespace-pre-wrap">{fb.text}</p>
                </div>
              )}
              {!fb && e.comment && <p className="mt-1.5 rounded-md bg-zinc-50 px-3 py-2 text-[13px] whitespace-pre-wrap text-zinc-700 italic">“{e.comment}”</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function FeedbackForm({ onSubmit, me }) {
  const [comment, setComment] = useState('');
  const [rating, setRating] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!comment.trim()) return;
    setBusy(true);
    const ok = await onSubmit(comment.trim(), rating ? Number(rating) : undefined);
    setBusy(false);
    if (ok) {
      setComment('');
      setRating('');
    }
  }

  return (
    <form onSubmit={submit} className="flex gap-3">
      <Avatar name={me.name} size="md" />
      <div className="flex-1 space-y-2">
        <Field label="Add feedback">
          {(id) => (
            <Textarea
              id={id}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="How did the conversation go? Strengths, concerns, recommendation…"
              onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === 'Enter' && submit(e)}
            />
          )}
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Select className="h-8 w-auto py-1 text-[13px]" value={rating} onChange={(e) => setRating(e.target.value)} aria-label="Rating (optional)">
              <option value="">No rating</option>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {'★'.repeat(n)} {n}/5
                </option>
              ))}
            </Select>
            <span className="hidden text-xs text-zinc-400 sm:inline">Feedback is permanent once posted.</span>
          </div>
          <Button type="submit" size="sm" loading={busy} disabled={!comment.trim()}>
            Post feedback
          </Button>
        </div>
      </div>
    </form>
  );
}
