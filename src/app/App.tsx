import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { RequireAuth } from '@/features/auth/RequireAuth';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';

const CustomerDashboardPage = lazy(() => import('@/features/customer/CustomerDashboardPage').then((module) => ({ default: module.CustomerDashboardPage })));
const CustomerRequireAuth = lazy(() => import('@/features/customer/CustomerDashboardPage').then((module) => ({ default: module.CustomerRequireAuth })));

const CustomerAccessPage = lazy(() => import('@/features/customer/CustomerAccessPage').then((module) => ({ default: module.CustomerAccessPage })));
const DiscoveryPage = lazy(() => import('@/features/discovery/DiscoveryPage').then((module) => ({ default: module.DiscoveryPage })));
const BarberLandingPage = lazy(() => import('@/features/discovery/BarberLandingPage').then((module) => ({ default: module.BarberLandingPage })));
const DemoPage = lazy(() => import('@/features/discovery/DemoPage').then((module) => ({ default: module.DemoPage })));
const LoginPage = lazy(() => import('@/features/auth/LoginPage').then((module) => ({ default: module.LoginPage })));
const SignupPage = lazy(() => import('@/features/auth/SignupPage').then((module) => ({ default: module.SignupPage })));
const BarbershopProvider = lazy(() => import('@/features/barbershops/BarbershopContext').then((module) => ({ default: module.BarbershopProvider })));
const HomePage = lazy(() => import('@/features/barbershops/HomePage').then((module) => ({ default: module.HomePage })));
const OnboardingPage = lazy(() => import('@/features/barbershops/OnboardingPage').then((module) => ({ default: module.OnboardingPage })));
const ProfilePage = lazy(() => import('@/features/barbershops/ProfilePage').then((module) => ({ default: module.ProfilePage })));
const RequestsPage = lazy(() => import('@/features/agenda/RequestsPage').then((module) => ({ default: module.RequestsPage })));
const NotesPage = lazy(() => import('@/features/notes/NotesPage').then((module) => ({ default: module.NotesPage })));
const CatalogPage = lazy(() => import('@/features/catalog/CatalogPage').then((module) => ({ default: module.CatalogPage })));
const FinancePage = lazy(() => import('@/features/finance/FinancePage').then((module) => ({ default: module.FinancePage })));
const SubscriptionPage = lazy(() => import('@/features/billing/SubscriptionPage').then((module) => ({ default: module.SubscriptionPage })));
const AcceptInvitePage = lazy(() => import('@/features/barbershops/AcceptInvitePage').then((module) => ({ default: module.AcceptInvitePage })));
const BarberJoinPage = lazy(() => import('@/features/barbershops/BarberJoinPage').then((module) => ({ default: module.BarberJoinPage })));
const TeamPage = lazy(() => import('@/features/barbershops/TeamPage').then((module) => ({ default: module.TeamPage })));
const BookingPage = lazy(() => import('@/features/booking/BookingPage').then((module) => ({ default: module.BookingPage })));
const ManagePage = lazy(() => import('@/features/booking/ManagePage').then((module) => ({ default: module.ManagePage })));
const AppLayout = lazy(() => import('@/shared/layout/AppLayout').then((module) => ({ default: module.AppLayout })));

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

function FlowAIPage() {
  const { active } = useBarbershops();
  const isOwner = active?.membership.role === 'owner';

  if (!isOwner) {
    return (
      <section className="mx-auto flex min-h-[60vh] max-w-3xl flex-col items-center justify-center rounded-3xl border border-white/10 bg-[#1C1C1C] p-8 text-center">
        <h1 className="text-xl font-semibold text-white">Acesso restrito</h1>
        <p className="mt-2 text-sm text-slate-400">O Flow.IA estará disponível somente para o proprietário da barbearia.</p>
      </section>
    );
  }

  return (
    <section className="relative mx-auto flex min-h-[65vh] max-w-4xl flex-col items-center justify-center overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-[#242424] via-[#1C1C1C] to-[#151515] px-6 py-14 text-center shadow-2xl shadow-black/20 sm:px-12">
      <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-[#2563EB]/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-[#2563EB]/10 blur-3xl" />
      <div className="relative flex h-20 w-20 items-center justify-center rounded-3xl border border-[#3B82F6]/30 bg-[#2563EB]/10 text-4xl text-[#93C5FD] shadow-lg shadow-black/20">✦</div>
      <span className="relative mt-8 rounded-full border border-[#3B82F6]/30 bg-[#2563EB]/10 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.22em] text-[#93C5FD]">Em breve</span>
      <h1 className="relative mt-5 text-3xl font-bold tracking-tight text-white sm:text-4xl">Uma nova inteligência para sua barbearia.</h1>
      <p className="relative mt-4 max-w-2xl text-sm leading-7 text-slate-400 sm:text-base">
        Estamos preparando uma nova inteligência para tornar a gestão da sua barbearia ainda mais inteligente.
      </p>
      <div className="relative mt-10 grid w-full max-w-2xl gap-3 text-left sm:grid-cols-3">
        <div className="rounded-2xl border border-white/10 bg-[#202020]/80 p-4">
          <span className="text-lg text-[#93C5FD]">◈</span>
          <p className="mt-3 text-sm font-semibold text-slate-200">Visão financeira</p>
          <p className="mt-1 text-xs leading-5 text-slate-500">Indicadores mais claros para apoiar suas decisões.</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#202020]/80 p-4">
          <span className="text-lg text-[#93C5FD]">⌁</span>
          <p className="mt-3 text-sm font-semibold text-slate-200">Análises inteligentes</p>
          <p className="mt-1 text-xs leading-5 text-slate-500">Informações organizadas para entender o negócio.</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#202020]/80 p-4">
          <span className="text-lg text-[#93C5FD]">✧</span>
          <p className="mt-3 text-sm font-semibold text-slate-200">Mais praticidade</p>
          <p className="mt-1 text-xs leading-5 text-slate-500">Uma experiência de gestão em evolução.</p>
        </div>
      </div>
      <p className="relative mt-8 text-xs text-slate-600">O Flow.IA ainda não está disponível.</p>
    </section>
  );
}

function RouteLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#111111] p-6 text-sm text-slate-300" role="status" aria-live="polite">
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
              <Route path="/demonstracao" element={<DemoPage />} />
              <Route path="/cliente/entrar" element={<CustomerAccessPage mode="login" />} />
              <Route path="/cliente/cadastro" element={<CustomerAccessPage mode="signup" />} />
              <Route element={<CustomerRequireAuth />}><Route path="/cliente" element={<CustomerDashboardPage />} /></Route>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/barbeiro/entrar" element={<BarberJoinPage />} />
              <Route path="/cadastro" element={<SignupPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/b/:slug" element={<BookingPage />} />
              <Route path="/r/:token" element={<ManagePage />} />

              <Route element={<RequireAuth />}>
                <Route path="/convite/:token" element={<AcceptInvitePage />} />

                <Route element={<BarbershopProvider><Outlet /></BarbershopProvider>}>
                  <Route path="/assinatura" element={<SubscriptionPage />} />
                  <Route element={<AppLayout />}>
                    <Route path="/app" element={<HomePage />} />
                    <Route path="/onboarding" element={<OnboardingPage />} />
                    <Route path="/perfil" element={<ProfilePage />} />
                    <Route path="/equipe" element={<TeamPage />} />
                    <Route path="/solicitacoes" element={<RequestsPage />} />
                    <Route path="/minhas-anotacoes" element={<NotesPage />} />
                    <Route path="/catalogo" element={<CatalogPage />} />
                    <Route path="/financeiro" element={<FinancePage />} />
                    <Route path="/flow-ia" element={<FlowAIPage />} />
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
