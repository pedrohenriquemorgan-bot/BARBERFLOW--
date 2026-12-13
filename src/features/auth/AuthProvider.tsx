import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/shared/lib/supabase';

interface AuthState {
  session: Session | null;
  user: User | null;
  loading: boolean;
  accountType: 'business' | 'barber' | 'customer' | null;
  accountTypeLoading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [accountType, setAccountType] = useState<'business' | 'barber' | 'customer' | null>(null);
  const [accountTypeLoading, setAccountTypeLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let authEventReceived = false;

    // Subscribe first so a fresh auth event cannot be overwritten by a slower
    // getSession() response from the previous state.
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      authEventReceived = true;
      setSession(next);
      setLoading(false);
    });

    void supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!active || authEventReceived) return;
        setSession(error ? null : data.session);
        setLoading(false);
      })
      .catch(() => {
        if (!active || authEventReceived) return;
        setSession(null);
        setLoading(false);
      });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const userId = session?.user.id;
    if (!userId) {
      setAccountType(null);
      setAccountTypeLoading(false);
      return () => { active = false; };
    }

    setAccountTypeLoading(true);
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('account_type')
          .eq('id', userId)
          .maybeSingle();
        if (!active) return;
        const value = data?.account_type;
        setAccountType(!error && (value === 'business' || value === 'barber' || value === 'customer') ? value : null);
      } catch {
        if (!active) return;
        setAccountType(null);
      } finally {
        if (active) setAccountTypeLoading(false);
      }
    })();

    return () => { active = false; };
  }, [session?.user.id]);

  const value = useMemo<AuthState>(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      accountType,
      accountTypeLoading,
      signOut: async () => {
        await supabase.auth.signOut();
      },
    }),
    [session, loading, accountType, accountTypeLoading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
