/** Loading, empty and error states, so every page handles them the same way. */

export const Spinner = ({ className = '' }) => (
  <span className={`inline-block size-5 animate-spin rounded-full border-2 border-zinc-300 border-r-zinc-700 ${className}`} role="status" aria-label="Loading" />
);

export const PageLoader = () => (
  <div className="flex h-64 items-center justify-center">
    <Spinner />
  </div>
);

export function ErrorBanner({ error, onRetry }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      <span className="mt-0.5 font-semibold">!</span>
      <p className="flex-1">{error.message || String(error)}</p>
      {onRetry && (
        <button onClick={onRetry} className="font-medium underline underline-offset-2 hover:text-red-950">
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, children, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <p className="text-sm font-medium text-zinc-900">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-zinc-500">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export const Card = ({ className = '', children, ...props }) => (
  <section className={`rounded-xl border border-zinc-200 bg-white ${className}`} {...props}>
    {children}
  </section>
);

export const CardHeader = ({ title, subtitle, action }) => (
  <div className="flex items-start justify-between gap-3 border-b border-zinc-100 px-5 py-3.5">
    <div>
      <h2 className="text-sm font-semibold text-zinc-900">{title}</h2>
      {subtitle && <p className="mt-0.5 text-xs text-zinc-500">{subtitle}</p>}
    </div>
    {action}
  </div>
);
