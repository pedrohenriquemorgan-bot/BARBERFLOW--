import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthProvider';
import { FullPageMessage } from '@/shared/ui/Screen';

/** Guarda de UX. A segurança real está no RLS e nas funções do banco. */
export function RequireAuth() {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageMessage>Carregando…</FullPageMessage>;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}
