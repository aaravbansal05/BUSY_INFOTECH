import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Button, Field, Input } from '../components/ui';

const DEMO_PASSWORD = 'Password123!';
const DEMO_ACCOUNTS = [
  { label: 'Recruiter', email: 'recruiter@busy.in', blurb: 'Full pipeline, openings, bulk actions, alerts' },
  { label: 'Interviewer', email: 'interviewer1@busy.in', blurb: 'Only assigned candidates, can leave feedback' },
];

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(null); // 'form' | demo email

  if (user) return <Navigate to={location.state?.from || '/dashboard'} replace />;

  async function signIn(e, p, source) {
    setError('');
    setPending(source);
    try {
      await login(e, p);
      navigate(location.state?.from || '/dashboard', { replace: true });
    } catch (err) {
      setError(err.message);
      setPending(null);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-zinc-900 text-white">
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M5 6h10M5 10h7M5 14h4" />
            </svg>
          </span>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Hiring Pipeline</h1>
            <p className="text-[13px] text-zinc-500">Sign in to continue</p>
          </div>
        </div>

        <form
          className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
          onSubmit={(e) => {
            e.preventDefault();
            signIn(email, password, 'form');
          }}
        >
          <Field label="Email">
            {(id) => <Input id={id} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />}
          </Field>
          <Field label="Password">
            {(id) => (
              <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            )}
          </Field>
          {error && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" loading={pending === 'form'} disabled={!!pending}>
            Sign in
          </Button>
        </form>

        <div className="mt-6">
          <div className="mb-3 flex items-center gap-3">
            <span className="h-px flex-1 bg-zinc-200" />
            <span className="text-xs font-medium tracking-wide text-zinc-500 uppercase">Quick demo login</span>
            <span className="h-px flex-1 bg-zinc-200" />
          </div>
          <div className="grid gap-2">
            {DEMO_ACCOUNTS.map((acct) => (
              <button
                key={acct.email}
                type="button"
                disabled={!!pending}
                onClick={() => {
                  setEmail(acct.email);
                  setPassword(DEMO_PASSWORD);
                  signIn(acct.email, DEMO_PASSWORD, acct.email);
                }}
                className="group flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-white px-4 py-3 text-left transition hover:border-zinc-300 hover:shadow-sm disabled:opacity-60"
              >
                <span>
                  <span className="block text-sm font-medium text-zinc-900">
                    {acct.label} <span className="font-normal text-zinc-500">({acct.email})</span>
                  </span>
                  <span className="block text-xs text-zinc-500">{acct.blurb}</span>
                </span>
                {pending === acct.email ? (
                  <span className="size-4 animate-spin rounded-full border-2 border-zinc-300 border-r-zinc-700" aria-hidden />
                ) : (
                  <span className="text-zinc-400 group-hover:text-zinc-700" aria-hidden>→</span>
                )}
              </button>
            ))}
          </div>
          <p className="mt-3 text-center text-xs text-zinc-500">
            All demo accounts use password <code className="rounded bg-zinc-100 px-1 py-0.5 text-zinc-700">{DEMO_PASSWORD}</code>
          </p>
        </div>
      </div>
    </div>
  );
}
