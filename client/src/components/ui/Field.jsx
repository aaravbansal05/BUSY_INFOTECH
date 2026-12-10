import { useId } from 'react';

const control =
  'block rounded-md border-0 bg-white px-3 py-2 text-sm text-zinc-900 ring-1 ring-inset ring-zinc-300 placeholder:text-zinc-400 focus:ring-2 focus:ring-inset focus:ring-indigo-500 focus:outline-none disabled:bg-zinc-50 disabled:text-zinc-500';

export function Field({ label, hint, error, children, required }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-[13px] font-medium text-zinc-700">
          {label}
          {required && <span className="ml-0.5 text-red-500">*</span>}
        </label>
      )}
      {typeof children === 'function' ? children(id) : children}
      {error ? <p className="text-xs text-red-600">{error}</p> : hint && <p className="text-xs text-zinc-500">{hint}</p>}
    </div>
  );
}

// Full width unless the caller sets its own width (w-auto, w-40, …).
const width = (className) => (/(^|\s)w-/.test(className) ? '' : 'w-full');

export const Input = ({ className = '', ...props }) => <input className={`${control} ${width(className)} h-9 ${className}`} {...props} />;

export const Textarea = ({ className = '', ...props }) => <textarea className={`${control} ${width(className)} min-h-20 ${className}`} {...props} />;

export const Select = ({ className = '', children, ...props }) => (
  <select className={`${control} ${width(className)} h-9 pr-8 ${className}`} {...props}>
    {children}
  </select>
);
