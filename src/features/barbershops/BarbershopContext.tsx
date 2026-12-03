import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthProvider';
import { listMyMemberships } from '@/features/barbershops/api';
import type { Membership } from '@/features/barbershops/api';

const STORAGE_KEY = 'bf.activeBarbershop';

export interface ActiveContext {
  membership: Membership;
  barbershop: NonNullable<Membership['barbershop']>;
}

interface State {
  loading: boolean;
  error: Error | null;
  options: ActiveContext[];
  active: ActiveContext | null;
  setActive: (barbershopId: string) => void;
}

const Ctx = createContext<State | null>(null);

export function BarbershopProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [preferred, setPreferred] = useState<string | null>(() => localStorage.getItem(STORAGE_KEY));

  const query = useQuery({
    queryKey: ['memberships', user?.id],
    queryFn: () => listMyMemberships(user!.id),
    enabled: Boolean(user),
  });

  const options = useMemo<ActiveContext[]>(
    () =>
      (query.data ?? []).flatMap((m) =>
        m.status === 'active' && m.barbershop ? [{ membership: m, barbershop: m.barbershop }] : [],
      ),
    [query.data],
  );

  // A preferência salva é só conveniência de UI: só vale se existir entre os vínculos devolvidos pelo RLS.
  const active = options.find((o) => o.barbershop.id === preferred) ?? options[0] ?? null;

  const setActive = useCallback((barbershopId: string) => {
    localStorage.setItem(STORAGE_KEY, barbershopId);
    setPreferred(barbershopId);
  }, []);

  const value = useMemo<State>(
    () => ({
      loading: query.isLoading,
      error: query.error instanceof Error ? query.error : null,
      options,
      active,
      setActive,
    }),
    [query.isLoading, query.error, options, active, setActive],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useBarbershops(): State {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useBarbershops deve ser usado dentro de BarbershopProvider');
  return ctx;
}
