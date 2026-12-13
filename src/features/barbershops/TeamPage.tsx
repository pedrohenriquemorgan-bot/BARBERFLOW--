import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { supabase } from '@/shared/lib/supabase';
import { describeError } from '@/shared/lib/errors';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { FullPageMessage } from '@/shared/ui/Screen';

type JoinRequest = {
  id: string;
  professional_name: string;
  requested_at: string;
  status: 'pending' | 'approved' | 'rejected';
};

export function TeamPage() {
  const { active } = useBarbershops();
  const queryClient = useQueryClient();
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const shopId = active?.barbershop.id;

  useEffect(() => {
    setGeneratedCode(null);
    setFeedback(null);
  }, [shopId]);

  const requests = useQuery({
    queryKey: ['barber-join-requests', shopId],
    enabled: Boolean(shopId && active?.membership.role === 'owner'),
    queryFn: async () => {
      const { data, error } = await supabase.from('barber_join_requests')
        .select('id,professional_name,requested_at,status')
        .eq('barbershop_id', shopId!)
        .eq('status', 'pending')
        .order('requested_at', { ascending: true });
      if (error) throw error;
      return (data ?? []) as JoinRequest[];
    },
  });

  const generateCode = useMutation({
    mutationFn: async () => {
      if (!shopId) throw new Error('Barbearia não selecionada.');
      const { data, error } = await supabase.rpc('generate_barbershop_join_code', { p_barbershop_id: shopId });
      if (error) throw error;
      return String(data);
    },
    onSuccess: (code) => {
      setGeneratedCode(code);
      setFeedback('Código gerado. Compartilhe com os profissionais que devem solicitar acesso.');
    },
    onError: (error) => setFeedback(describeError(error)),
  });

  const reviewRequest = useMutation({
    mutationFn: async ({ id, approve }: { id: string; approve: boolean }) => {
      const { error } = await supabase.rpc('review_barber_join_request', {
        p_request_id: id,
        p_approve: approve,
      });
      if (error) throw error;
    },
    onSuccess: async (_data, variables) => {
      setFeedback(variables.approve ? 'Profissional aprovado e adicionado à equipe.' : 'Solicitação recusada.');
      await queryClient.invalidateQueries({ queryKey: ['barber-join-requests', shopId] });
      await queryClient.invalidateQueries({ queryKey: ['memberships'] });
    },
    onError: (error) => setFeedback(describeError(error)),
  });

  if (!active) return <FullPageMessage>Selecione uma barbearia.</FullPageMessage>;
  if (active.membership.role !== 'owner') return <FullPageMessage>Somente o proprietário pode gerenciar a equipe.</FullPageMessage>;

  const copyCode = async () => {
    if (!generatedCode) return;
    try {
      await navigator.clipboard.writeText(generatedCode);
      setFeedback('Código copiado.');
    } catch {
      setFeedback('Não foi possível copiar automaticamente. Selecione o código e copie manualmente.');
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Equipe e acessos</h1>
        <p className="mt-1 text-sm text-slate-500">Compartilhe um código com o barbeiro. Ele solicita entrada e você decide quem pode participar.</p>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <h2 className="text-base font-semibold text-slate-900">Código da barbearia</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">O código pode ser usado por vários profissionais. Gerar outro código desativa imediatamente o anterior.</p>
        {generatedCode ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Código ativo</p>
            <p className="mt-2 select-all text-3xl font-black tracking-[0.16em] text-slate-900">{generatedCode}</p>
            <Button type="button" onClick={() => void copyCode()} className="mt-4 w-full sm:w-auto">Copiar código</Button>
          </div>
        ) : null}
        <Button type="button" loading={generateCode.isPending} onClick={() => generateCode.mutate()} className="mt-4 w-full sm:w-auto">
          {generatedCode ? 'Gerar novo código' : 'Gerar código de acesso'}
        </Button>
        {feedback ? <div className="mt-4"><Alert tone="info">{feedback}</Alert></div> : null}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Solicitações de entrada</h2>
            <p className="mt-1 text-sm text-slate-500">Confira o nome e aprove ou recuse cada profissional.</p>
          </div>
          <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">{requests.data?.length ?? 0} pendentes</span>
        </div>
        {requests.isLoading ? <p className="mt-4 text-sm text-slate-500">Carregando solicitações…</p> : null}
        {requests.isError ? <div className="mt-4"><Alert>{describeError(requests.error)}</Alert></div> : null}
        {!requests.isLoading && !requests.isError && requests.data?.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-6 text-center">
            <p className="font-medium text-slate-700">Nenhuma solicitação pendente.</p>
            <p className="mt-1 text-sm text-slate-500">Quando um barbeiro usar seu código, a solicitação aparecerá aqui.</p>
          </div>
        ) : null}
        <div className="mt-4 space-y-3">
          {requests.data?.map((request) => (
            <article key={request.id} className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 p-4 sm:flex-row sm:items-center">
              <div>
                <p className="font-semibold text-slate-900">{request.professional_name}</p>
                <p className="mt-1 text-xs text-slate-500">Solicitou em {new Date(request.requested_at).toLocaleString('pt-BR')}</p>
              </div>
              <div className="flex gap-2">
                <Button type="button" loading={reviewRequest.isPending} disabled={reviewRequest.isPending} onClick={() => reviewRequest.mutate({ id: request.id, approve: false })}>Recusar</Button>
                <Button type="button" loading={reviewRequest.isPending} disabled={reviewRequest.isPending} onClick={() => reviewRequest.mutate({ id: request.id, approve: true })}>Aprovar</Button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
