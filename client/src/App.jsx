import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { AlertsProvider } from './context/AlertsContext';
import Layout from './components/Layout';
import { PageLoader } from './components/ui';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import ApplicationsPage from './pages/ApplicationsPage';
import ApplicationDetailPage from './pages/ApplicationDetailPage';
import OpeningsPage from './pages/OpeningsPage';
import OpeningDetailPage from './pages/OpeningDetailPage';
import AlertsPage from './pages/AlertsPage';
import NotFoundPage from './pages/NotFoundPage';

/** Requires a signed-in user; optionally a role. The server enforces the same rules. */
function Protected({ role, children }) {
  const { user, status } = useAuth();
  const location = useLocation();
  if (status === 'checking') return <PageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (role && user.role !== role) return <Navigate to="/dashboard" replace />;
  return children;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/applications" element={<ApplicationsPage />} />
        <Route path="/applications/:id" element={<ApplicationDetailPage />} />
        <Route path="/openings" element={<Protected role="RECRUITER"><OpeningsPage /></Protected>} />
        <Route path="/openings/:id" element={<Protected role="RECRUITER"><OpeningDetailPage /></Protected>} />
        <Route path="/alerts" element={<Protected role="RECRUITER"><AlertsPage /></Protected>} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AlertsProvider>
          <AppRoutes />
        </AlertsProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
