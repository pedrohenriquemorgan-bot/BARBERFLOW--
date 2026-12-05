import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { RequireAuth } from '@/features/auth/RequireAuth';

const CustomerDashboardPage = lazy(() => import('@/features/customer/CustomerDashboardPage').then((module) => ({ default: module.CustomerDashboardPage })));
const CustomerRequireAuth = lazy(() => import('@/features/customer/CustomerDashboardPage').then((module) => ({ default: module.CustomerRequireAuth })));
const CustomerRequireAuth = lazy(() => import('@/features/customer/CustomerDashboardPage').then((module) => ({ default: module.CustomerRequireAuth })));
const CustomerAccessPage = lazy(() => import('@/features/customer/CustomerAccessPage').then((module) => ({ default: module.CustomerAccessPage })));
const DiscoveryPage = lazy(() => import('@/features/discovery/DiscoveryPage').then((module) => ({ default: module.DiscoveryPage })));
const BarberLandingPage = lazy(() => import('@/features/discovery/BarberLandingPage').then((module) => ({ default: module.BarberLandingPage })));
const LoginPage = lazy(() => import('@/features/auth/LoginPage').then((module) => ({ default: module.LoginPage })));
const SignupPage = lazy(() => import('@/features/auth/SignupPage').then((module) => ({ default: module.SignupPage })));
const BarbershopProvider = lazy(() => import('@/features/barbershops/BarbershopContext').then((module) => ({ default: module.BarbershopProvider })));
const HomePage = lazy(() => import('@/features/barbershops/HomePage').then((module) => ({ default: module.HomePage })));
const OnboardingPage = lazy(() => import('@/features/barbershops/OnboardingPage').then((module) => ({ default: module.OnboardingPage })));
const ProfilePage = lazy(() => import('@/features/barbershops/ProfilePage').then((module) => ({ default: module.ProfilePage })));
const RequestsPage = lazy(() => import('@/features/agenda/RequestsPage').then((module) => ({ default: module.RequestsPage })));
const CatalogPage = lazy(() => import('@/features/catalog/CatalogPage').then((module) => ({ default: module.CatalogPage })));
const FinancePage = lazy(() => import('@/features/finance/FinancePage').then((module) => ({ default: module.FinancePage })));
const AcceptInvitePage = lazy(() => import('@/features/barbershops/AcceptInvitePage').then((module) => ({ default: module.AcceptInvitePage })));
const BookingPage = lazy(() => import('@/features/booking/BookingPage').then((module) => ({ default: module.BookingPage })));
const ManagePage = lazy(() => import('@/features/booking/ManagePage').then((module) => ({ default: module.ManagePage })));
const AppLayout = lazy(() => import('@/shared/layout/AppLayout').then((module) => ({ default: module.AppLayout })));

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

function RouteLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#11101b] p-6 text-sm text-slate-300" role="status" aria-live="polite">
      Carregando…
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Suspense fallback={<RouteLoading />}>
            <Routes>
              <Route path="/" element={<DiscoveryPage />} />
              <Route path="/sou-barbeiro" element={<BarberLandingPage />} />
              <Route path="/cliente/entrar" element={<CustomerAccessPage mode="login" />} />
              <Route path="/cliente/cadastro" element={<CustomerAccessPage mode="signup" />} />
              <Route element={<CustomerRequireAuth />}><Route path="/cliente" element={<CustomerDashboardPage />} /></Route>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/cadastro" element={<SignupPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/b/:slug" element={<BookingPage />} />
              <Route path="/r/:token" element={<ManagePage />} />

              <Route element={<RequireAuth />}>
                <Route path="/convite/:token" element={<AcceptInvitePage />} />

                <Route element={<BarbershopProvider><Outlet /></BarbershopProvider>}>
                  <Route element={<AppLayout />}>
                    <Route path="/app" element={<HomePage />} />
                    <Route path="/onboarding" element={<OnboardingPage />} />
                    <Route path="/perfil" element={<ProfilePage />} />
                    <Route path="/solicitacoes" element={<RequestsPage />} />
                    <Route path="/catalogo" element={<CatalogPage />} />
                    <Route path="/financeiro" element={<FinancePage />} />
                  </Route>
                </Route>
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
