import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAlerts } from '../context/AlertsContext';
import { RoleBadge, Avatar } from './Badges';

function NavItem({ to, children, badge }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        `relative inline-flex h-9 items-center gap-2 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors ${
          isActive ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900'
        }`
      }
    >
      {children}
      {badge > 0 && (
        <span
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold text-white"
          aria-label={`${badge} stalled`}
        >
          {badge}
        </span>
      )}
    </NavLink>
  );
}

export default function Layout() {
  const { user, isRecruiter, logout } = useAuth();
  const { count } = useAlerts();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-zinc-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-md bg-zinc-900 text-white">
              <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                <path d="M5 6h10M5 10h7M5 14h4" />
              </svg>
            </span>
            <span className="hidden text-sm font-semibold tracking-tight sm:inline">Hiring Pipeline</span>
          </div>

          <nav className="-mx-1 flex flex-1 items-center gap-1 overflow-x-auto px-1" aria-label="Main">
            <NavItem to="/dashboard">Dashboard</NavItem>
            <NavItem to="/applications">Candidates</NavItem>
            {isRecruiter && <NavItem to="/openings">Job Openings</NavItem>}
            {isRecruiter && (
              <NavItem to="/alerts" badge={count}>
                Stalled Alerts
              </NavItem>
            )}
          </nav>

          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2.5 md:flex">
              <Avatar name={user.name} />
              <div className="leading-tight">
                <p className="text-[13px] font-medium text-zinc-900">{user.name}</p>
                <RoleBadge role={user.role} />
              </div>
            </div>
            <button
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="rounded-md px-2.5 py-1.5 text-[13px] font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, back }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back}
        <h1 className="truncate text-xl font-semibold tracking-tight text-zinc-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
