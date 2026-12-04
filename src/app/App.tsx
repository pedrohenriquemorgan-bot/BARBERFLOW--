
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/features/auth/AuthProvider';
import { RequireAuth } from '@/features/auth/RequireAuth';
import { LoginPage } from '@/features/auth/LoginPage';
import { SignupPage } from '@/features/auth/SignupPage';
import { BarbershopProvider } from '@/features/barbershops/BarbershopContext';
import { HomePage } from '@/features/barbershops/HomePage';
import { OnboardingPage } from '@/features/barbershops/OnboardingPage';
import { ProfilePage } from '@/features/barbershops/ProfilePage';
import { RequestsPage } from '@/features/agenda/RequestsPage';
import { CatalogPage } from '@/features/catalog/CatalogPage';
import { FinancePage } from '@/features/finance/FinancePage';
import { AcceptInvitePage } from '@/features/barbershops/AcceptInvitePage';
import { BookingPage } from '@/features/booking/BookingPage';
import { ManagePage } from '@/features/booking/ManagePage';
import { AppLayout } from '@/shared/layout/AppLayout';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/b/:slug" element={<BookingPage />} />
            <Route path="/r/:token" element={<ManagePage />} />

            <Route element={<RequireAuth />}>
              <Route path="/convite/:token" element={<AcceptInvitePage />} />

              <Route element={<BarbershopProvider><Outlet /></BarbershopProvider>}>
                <Route element={<AppLayout />}>
                  <Route path="/" element={<HomePage />} />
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
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

