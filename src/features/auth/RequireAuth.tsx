import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthProvider';
import { FullPageMessage } from '@/shared/ui/Screen';

/** Guarda de UX. A segurança real está no RLS e nas funções do banco. */
export function RequireAuth() {
  const { session, loading, accountType, accountTypeLoading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageMessage>Carregando…</FullPageMessage>;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (accountTypeLoading) return <FullPageMessage>Verificando sua conta…</FullPageMessage>;
  if (accountType === 'customer') return <Navigate to="/cliente" replace />;
  if (accountType !== 'business' && accountType !== 'barber') return <FullPageMessage>Não foi possível validar o tipo da sua conta. Atualize a página ou entre novamente.</FullPageMessage>;
  return <Outlet />;
}
