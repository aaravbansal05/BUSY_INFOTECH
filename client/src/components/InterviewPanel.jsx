/** Interview panel (Goal 5): recruiters assign/remove; interviewers see who's on it. */
import { useState } from 'react';
import { usersApi } from '../api/endpoints';
import { useApi } from '../hooks/useApi';
import { Avatar } from './Badges';
import { Button, Select } from './ui';
import { formatDate } from '../lib/format';

export default function InterviewPanel({ interviewers, canEdit, onAssign, onRemove }) {
  const all = useApi(() => (canEdit ? usersApi.interviewers() : Promise.resolve({ data: [] })), [canEdit]);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(null);

  const assignedIds = new Set(interviewers.map((i) => i.id));
  const available = (all.data?.data || []).filter((u) => !assignedIds.has(u.id));

  async function run(key, fn) {
    setBusy(key);
    await fn();
    setBusy(null);
  }

  return (
    <div className="space-y-3">
      {interviewers.length ? (
        <ul className="space-y-2">
          {interviewers.map((i) => (
            <li key={i.id} className="flex items-center gap-2.5">
              <Avatar name={i.name} size="md" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-zinc-900">{i.name}</p>
                <p className="truncate text-xs text-zinc-500">
                  {i.email} · since {formatDate(i.assignedAt)}
                </p>
              </div>
              {canEdit && (
                <Button size="sm" variant="ghost" loading={busy === i.id} onClick={() => run(i.id, () => onRemove(i.id))} aria-label={`Remove ${i.name} from panel`}>
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-500">No interviewers assigned yet.</p>
      )}

      {canEdit && (
        <form
          className="flex gap-2 border-t border-zinc-100 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (pick) run('add', async () => (await onAssign([pick])) && setPick(''));
          }}
        >
          <Select value={pick} onChange={(e) => setPick(e.target.value)} className="flex-1" aria-label="Interviewer to assign">
            <option value="">{all.loading ? 'Loading…' : available.length ? 'Choose an interviewer…' : 'Everyone is assigned'}</option>
            {available.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="secondary" disabled={!pick} loading={busy === 'add'}>
            Assign
          </Button>
        </form>
      )}
    </div>
  );
}
