import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, publicApi } from '@/features/booking/publicApi';
import { formatDateTime } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { FullPageMessage } from '@/shared/ui/Screen';

const STATUS_LABEL = {
  pending: 'Aguardando aprovação', confirmed: 'Confirmado', rejected: 'Recusado', cancelled: 'Cancelado',
  expired: 'Expirado', completed: 'Concluído', no_show: 'Não compareceu',
} as const;

export function ManagePage() {
  const { token = '' } = useParams();
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ['public-appointment', token], queryFn: () => publicApi.get(token), retry: false });
  const cancel = useMutation({
    mutationFn: () => publicApi.cancel(token),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['public-appointment', token] }),
  });

  if (q.isLoading) return <FullPageMessage>Carregando…</FullPageMessage>;
  if (q.isError || !q.data) return <FullPageMessage>Link inválido ou expirado.</FullPageMessage>;
  const a = q.data;
  const tz = 'America/Sao_Paulo'; // a página pública da reserva exibe no fuso padrão até a API devolver o fuso da barbearia

  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-8">
      <h1 className="text-2xl font-semibold">{a.barbershop_name}</h1>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-slate-600">Situação</dt><dd className="font-medium">{STATUS_LABEL[a.status]}</dd>
        <dt className="text-slate-600">Serviço</dt><dd>{a.service_name}</dd>
        <dt className="text-slate-600">Profissional</dt><dd>{a.professional_name}</dd>
        <dt className="text-slate-600">Horário</dt><dd>{formatDateTime(a.starts_at, tz)}</dd>
      </dl>
      {a.status === 'pending' ? <Alert tone="info">Sua solicitação ainda depende de aprovação.</Alert> : null}
      {cancel.isError ? <Alert>{cancel.error instanceof ApiError ? cancel.error.message : 'Não foi possível cancelar.'}</Alert> : null}
      {a.can_cancel ? (
        <Button variant="secondary" loading={cancel.isPending} onClick={() => { if (window.confirm('Cancelar esta reserva?')) cancel.mutate(); }}>
          Cancelar reserva
        </Button>
      ) : a.status === 'confirmed' ? (
        <p className="text-sm text-slate-600">O prazo de cancelamento terminou. Entre em contato com a barbearia.</p>
      ) : null}
    </main>
  );
}
