/** Create/edit forms for applications and job openings. Server validation errors are shown inline. */
import { useEffect, useState } from 'react';
import { Button, Field, Input, Modal, Select, Textarea } from './ui';

const SOURCE_SUGGESTIONS = ['LinkedIn', 'Referral', 'Careers Page', 'Indeed', 'Agency', 'Job fair'];

function useForm(initial, open) {
  const [values, setValues] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setValues(initial);
      setError('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const set = (k) => (e) => setValues((v) => ({ ...v, [k]: e.target.value }));
  return { values, set, error, setError, busy, setBusy };
}

async function submitWith(form, onSubmit, onClose) {
  form.setBusy(true);
  form.setError('');
  try {
    await onSubmit(form.values);
    onClose();
  } catch (err) {
    form.setError(err.message);
  } finally {
    form.setBusy(false);
  }
}

export function ApplicationFormModal({ open, onClose, onSubmit, initial, title, submitLabel }) {
  const form = useForm(
    { candidateName: '', candidateEmail: '', source: '', notes: '', ...(initial || {}) },
    open
  );
  const { values, set } = form;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="application-form" loading={form.busy}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        id="application-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submitWith(form, onSubmit, onClose);
        }}
      >
        <Field label="Candidate name" required>
          {(id) => <Input id={id} value={values.candidateName} onChange={set('candidateName')} required maxLength={200} />}
        </Field>
        <Field label="Email" required>
          {(id) => <Input id={id} type="email" value={values.candidateEmail} onChange={set('candidateEmail')} required />}
        </Field>
        <Field label="Source" required hint="Where the candidate came from">
          {(id) => (
            <>
              <Input id={id} list="source-suggestions" value={values.source} onChange={set('source')} required maxLength={100} />
              <datalist id="source-suggestions">
                {SOURCE_SUGGESTIONS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Notes">
          {(id) => <Textarea id={id} value={values.notes || ''} onChange={set('notes')} placeholder="Anything the team should know" />}
        </Field>
        {form.error && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {form.error}
          </p>
        )}
      </form>
    </Modal>
  );
}

export function OpeningFormModal({ open, onClose, onSubmit, initial, title, submitLabel }) {
  const form = useForm({ title: '', department: '', description: '', status: 'OPEN', ...(initial || {}) }, open);
  const { values, set } = form;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="opening-form" loading={form.busy}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form
        id="opening-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submitWith(form, onSubmit, onClose);
        }}
      >
        <Field label="Title" required>
          {(id) => <Input id={id} value={values.title} onChange={set('title')} required maxLength={200} placeholder="e.g. Senior Backend Engineer" />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Department" required>
            {(id) => (
              <>
                <Input id={id} list="department-suggestions" value={values.department} onChange={set('department')} required maxLength={100} />
                <datalist id="department-suggestions">
                  {['Engineering', 'Sales', 'Support', 'Marketing', 'Operations'].map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="Status">
            {(id) => (
              <Select id={id} value={values.status} onChange={set('status')}>
                <option value="OPEN">Open</option>
                <option value="CLOSED">Closed</option>
              </Select>
            )}
          </Field>
        </div>
        <Field label="Description" required>
          {(id) => <Textarea id={id} value={values.description} onChange={set('description')} required className="min-h-28" />}
        </Field>
        {form.error && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {form.error}
          </p>
        )}
      </form>
    </Modal>
  );
}
