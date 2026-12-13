import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/AuthProvider';
import { supabase } from '@/shared/lib/supabase';
import { describeError } from '@/shared/lib/errors';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { TextField } from '@/shared/ui/TextField';
import { CenteredCard } from '@/shared/ui/Screen';

type JoinRequest = {
  request_id: string;
  barbershop_id: string;
  barbershop_name: string;
  status: 'pending' | 'approved' | 'rejected';
  requested_at: string;
  reviewed_at: string | null;
};

export function BarberJoinPage() {
  const { session, accountType, accountTypeLoading } = useAuth();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const requests = useQuery({
    queryKey: ['my-barber-join-requests', session?.user.id],
    enabled: Boolean(session && (accountType === 'barber' || accountType === 'business')),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_my_barber_join_requests');
      if (error) throw error;
      return (data ?? []) as JoinRequest[];
    },
  });

  const requestAccess = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('request_barbershop_access', { p_code: code });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return row as { request_id: string; barbershop_name: string } | null;
    },
    onSuccess: async (row) => {
      setErrorMessage(null);
      setSuccessMessage(row?.barbershop_name
        ? 'Solicitação enviada para ' + row.barbershop_name + '. Aguarde a aprovação do proprietário.'
        : 'Solicitação enviada. Aguarde a aprovação do proprietário.');
      setCode('');
      await queryClient.invalidateQueries({ queryKey: ['my-barber-join-requests', session?.user.id] });
    },
    onError: (error) => {
      setSuccessMessage(null);
      const message = error instanceof Error ? error.message : '';
      if (message.includes('join_rate_limited')) {
        setErrorMessage('Muitas tentativas em pouco tempo. Aguarde um minuto e tente novamente.');
      } else if (message.includes('invalid_join_code') || message.includes('BF404')) {
        setErrorMessage('Código não encontrado ou desativado. Confira com o proprietário e tente novamente.');
      } else if (message.includes('already_member')) {
        setErrorMessage('Você já faz parte desta barbearia.');
      } else if (message.includes('barber_account_required')) {
        setErrorMessage('Esta conta é de cliente. Entre com uma conta profissional ou crie uma conta de barbeiro.');
      } else {
        setErrorMessage(describeError(error));
      }
    },
  });

  if (!session) {
    return (
      <CenteredCard title="Acesso do barbeiro" subtitle="Entre na sua conta ou crie uma conta profissional para solicitar acesso à sua barbearia.">
        <div className="space-y-3">
          <Link to="/login?tipo=barbeiro" className="flex min-h-12 w-full items-center justify-center rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white">Já tenho uma conta</Link>
          <Link to="/cadastro?tipo=barbeiro" className="flex min-h-12 w-full items-center justify-center rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700">Criar conta de barbeiro</Link>
          <Link to="/" className="block text-center text-sm text-slate-500 hover:underline">Voltar ao início</Link>
        </div>
      </CenteredCard>
    );
  }

  if (accountTypeLoading) return <CenteredCard title="Verificando sua conta…">Aguarde um instante.</CenteredCard>;

  if (accountType !== 'barber' && accountType !== 'business') {
    return (
      <CenteredCard title="Use uma conta profissional" subtitle="Sua conta atual está configurada como cliente.">
        <Alert>Para entrar em uma equipe, use uma conta profissional. Sua conta de cliente continua funcionando normalmente.</Alert>
        <div className="space-y-3">
          <Link to="/cadastro?tipo=barbeiro" className="flex min-h-12 items-center justify-center rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white">Criar conta de barbeiro</Link>
          <button type="button" onClick={() => void supabase.auth.signOut()} className="w-full text-sm font-semibold text-slate-600 hover:underline">Sair desta conta</button>
        </div>
      </CenteredCard>
    );
  }

  return (
    <CenteredCard title="Entre na sua barbearia" subtitle="Digite o código que o proprietário compartilhou com você.">
      <form
        className="space-y-4"
        onSubmit={(event) => { event.preventDefault(); setErrorMessage(null); setSuccessMessage(null); requestAccess.mutate(); }}
      >
        {errorMessage ? <Alert>{errorMessage}</Alert> : null}
        {successMessage ? <Alert tone="info">{successMessage}</Alert> : null}
        <TextField
          label="Código da barbearia"
          placeholder="BF-XXXXXXXXXXXXXXXXXXXX"
          autoComplete="off"
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
          maxLength={23}
        />
        <Button type="submit" loading={requestAccess.isPending} disabled={code.trim().length < 8} className="w-full">Solicitar entrada</Button>
      </form>

      <section className="mt-6 space-y-3 border-t border-slate-200 pt-5">
        <h2 className="text-sm font-semibold text-slate-800">Minhas solicitações</h2>
        {requests.isLoading ? <p className="text-sm text-slate-500">Carregando solicitações…</p> : null}
        {requests.isError ? <Alert>{describeError(requests.error)}</Alert> : null}
        {requests.data?.length === 0 ? <p className="text-sm text-slate-500">Você ainda não solicitou entrada em uma barbearia.</p> : null}
        {requests.data?.map((item) => (
          <div key={item.request_id} className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center justify-between gap-3">
              <p className="font-semibold text-slate-800">{item.barbershop_name}</p>
              <span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' + (item.status === 'approved' ? 'bg-emerald-50 text-emerald-700' : item.status === 'rejected' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700')}>
                {item.status === 'approved' ? 'Aprovada' : item.status === 'rejected' ? 'Recusada' : 'Aguardando'}
              </span>
            </div>
            {item.status === 'approved' ? <Link to="/app" className="mt-2 inline-flex text-sm font-semibold text-brand-700 underline">Entrar no painel do barbeiro</Link> : null}
          </div>
        ))}
      </section>
      <p className="mt-5 text-center text-xs text-slate-500"><Link to="/" className="hover:underline">Voltar ao início</Link></p>
    </CenteredCard>
  );
}
