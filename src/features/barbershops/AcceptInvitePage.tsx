import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/shared/lib/supabase';
import { describeError } from '@/shared/lib/errors';
import { Alert } from '@/shared/ui/Alert';
import { CenteredCard } from '@/shared/ui/Screen';

/** Aceita o convite assim que a pessoa autentica (e-mail confirmado e igual ao convidado, validado no banco). */
export function AcceptInvitePage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const { error: rpcError } = await supabase.rpc('accept_barber_invitation', { p_token: token });
      if (rpcError) { setError(describeError(rpcError)); return; }
      await queryClient.invalidateQueries({ queryKey: ['memberships'] });
      navigate('/app', { replace: true });
    })();
  }, [token, navigate, queryClient]);

  return (
    <CenteredCard title="Convite">
      {error ? <Alert>{error}</Alert> : <p className="text-sm text-slate-700">Validando seu convite…</p>}
      {error ? <Link to="/" className="text-sm font-medium text-brand-700 underline">Ir para o início</Link> : null}
    </CenteredCard>
  );
}
