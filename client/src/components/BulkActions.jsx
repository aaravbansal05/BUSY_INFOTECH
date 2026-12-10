import { useState } from 'react';
import { Button, Modal, Field, Textarea } from './ui';
import { PipelineStageBadge } from './Badges';

/** Floating bar shown while candidates are selected (recruiters only). */
export function BulkActionBar({ count, busy, onAdvance, onReject, onClear }) {
  if (!count) return null;
  return (
    <div className="fixed inset-x-0 bottom-5 z-40 flex justify-center px-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-zinc-900 py-2 pr-2 pl-4 text-sm text-white shadow-2xl ring-1 ring-zinc-800">
        <span className="mr-2 font-medium tabular-nums">{count} selected</span>
        <Button size="sm" variant="secondary" onClick={onAdvance} loading={busy === 'ADVANCE'} disabled={!!busy}>
          Bulk Advance
        </Button>
        <Button size="sm" variant="danger" onClick={onReject} loading={busy === 'REJECT'} disabled={!!busy}>
          Bulk Reject
        </Button>
        <button onClick={onClear} disabled={!!busy} className="rounded-md px-2.5 py-1.5 text-[13px] text-zinc-300 hover:bg-zinc-800 hover:text-white">
          Clear
        </button>
      </div>
    </div>
  );
}

/** Asks for an optional note before rejecting one or many candidates. */
export function RejectModal({ open, onClose, onConfirm, title, description, busy }) {
  const [comment, setComment] = useState('');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={busy} onClick={() => onConfirm(comment.trim()).then(() => setComment(''))}>
            Reject
          </Button>
        </>
      }
    >
      <Field label="Rejection note" hint="Optional. Recorded permanently in the timeline.">
        {(id) => <Textarea id={id} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="e.g. Compensation expectations too far apart" />}
      </Field>
    </Modal>
  );
}

/** Per-candidate outcome of a bulk action: what moved, and what was refused and why. */
export function BulkResultModal({ result, onClose }) {
  if (!result) return null;
  const { action, succeeded, failed } = result;
  const verb = action === 'ADVANCE' ? 'advanced' : 'rejected';
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Bulk ${action === 'ADVANCE' ? 'advance' : 'reject'} finished`}
      description={`${succeeded.length} ${verb}, ${failed.length} refused.`}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="space-y-5">
        <section>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-emerald-800">
            <span className="flex size-5 items-center justify-center rounded-full bg-emerald-100 text-xs">✓</span>
            Succeeded ({succeeded.length})
          </h3>
          {succeeded.length ? (
            <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
              {succeeded.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="font-medium text-zinc-900">{s.candidateName}</span>
                  <span className="flex items-center gap-1.5">
                    <PipelineStageBadge stage={s.fromStage} />
                    <span className="text-zinc-400" aria-label="to">→</span>
                    <PipelineStageBadge stage={s.toStage} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-500">No candidates were moved.</p>
          )}
        </section>

        <section>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-red-800">
            <span className="flex size-5 items-center justify-center rounded-full bg-red-100 text-xs">✕</span>
            Refused / failed ({failed.length})
          </h3>
          {failed.length ? (
            <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
              {failed.map((f) => (
                <li key={f.id} className="px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-zinc-900">{f.candidateName || <code className="text-xs">{f.id}</code>}</span>
                    {f.currentStage && <PipelineStageBadge stage={f.currentStage} />}
                  </div>
                  <p className="mt-0.5 text-[13px] text-red-700">{f.reason}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-500">Every selected candidate was eligible.</p>
          )}
        </section>
      </div>
    </Modal>
  );
}
