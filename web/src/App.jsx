import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth.jsx';
import { ToastProvider } from './lib/toast.jsx';
import { LiveProvider } from './lib/live.jsx';
import { EndpointsProvider } from './lib/endpoints.jsx';
import { Layout } from './components/Layout.jsx';
import AuthPage from './pages/AuthPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import EndpointPage from './pages/EndpointPage.jsx';
import ForgotPasswordPage from './pages/ForgotPasswordPage.jsx';
import ResetPasswordPage from './pages/ResetPasswordPage.jsx';

function Protected() {
  const { user, loading } = useAuth();
  if (loading) return <div className="empty" style={{ height: '100vh' }} role="status">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return (
    <LiveProvider>
      <EndpointsProvider>
        <Layout />
      </EndpointsProvider>
    </LiveProvider>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<AuthPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route element={<Protected />}>
            <Route index element={<DashboardPage />} />
            <Route path="endpoints/:id" element={<EndpointPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </ToastProvider>
  );
}
