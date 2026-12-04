import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, publicApi } from '@/features/booking/publicApi';
import { formatDateTime } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { FullPageMessage } from '@/shared/ui/Screen';

const STATUS_LABEL = {
  pending: 'Aguardando aprovação', confirmed: 'Agendamento confirmado', rejected: 'Solicitação recusada', cancelled: 'Agendamento cancelado',
  expired: 'Solicitação expirada', completed: 'Atendimento concluído', no_show: 'Não compareceu',
} as const;

const STATUS_STYLE = {
  pending: 'border-amber-400/20 bg-amber-400/10 text-amber-200',
  confirmed: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200',
  rejected: 'border-red-400/20 bg-red-400/10 text-red-200',
  cancelled: 'border-slate-400/20 bg-slate-400/10 text-slate-300',
  expired: 'border-slate-400/20 bg-slate-400/10 text-slate-300',
  completed: 'border-violet-400/20 bg-violet-400/10 text-violet-200',
  no_show: 'border-slate-400/20 bg-slate-400/10 text-slate-300',
} as const;

export function ManagePage() {
  const { token = '' } = useParams();
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ['public-appointment', token], queryFn: () => publicApi.get(token), retry: false });
  const cancel = useMutation({
    mutationFn: () => publicApi.cancel(token),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['public-appointment', token] }),
  });

  if (q.isLoading) return <FullPageMessage>Carregando agendamento…</FullPageMessage>;
  if (q.isError || !q.data) return <FullPageMessage>Link inválido ou expirado.</FullPageMessage>;

  const a = q.data;
  const tz = 'America/Sao_Paulo'; // A API ainda não devolve o fuso horário da barbearia.

  return (
    <main className="min-h-screen bg-[#11101b] px-4 py-8 text-slate-100 sm:py-12">
      <div className="mx-auto max-w-xl">
        <header className="mb-6">
          <Link to={`/b/${a.barbershop_slug}`} className="inline-flex items-center gap-2 text-sm font-medium text-violet-300 transition hover:text-violet-200">
            <span aria-hidden="true">←</span> Página da barbearia
          </Link>
          <p className="mt-6 text-xs font-bold uppercase tracking-[0.2em] text-violet-300">Área do cliente</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{a.barbershop_name}</h1>
          <p className="mt-2 text-sm text-slate-400">Consulte os detalhes e a situação da sua reserva.</p>
        </header>

        <section className="overflow-hidden rounded-3xl border border-white/10 bg-[#1d1b2b] shadow-2xl shadow-black/20">
          <div className="border-b border-white/10 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-semibold text-slate-200">Detalhes do agendamento</p>
              <span className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${STATUS_STYLE[a.status]}`}>{STATUS_LABEL[a.status]}</span>
            </div>
            <div className="mt-6 rounded-2xl border border-violet-400/15 bg-violet-500/[0.07] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-violet-300">Data e horário</p>
              <p className="mt-2 text-lg font-bold capitalize text-white">{formatDateTime(a.starts_at, tz)}</p>
            </div>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl bg-white/[0.035] p-4">
                <dt className="text-xs font-medium text-slate-500">Serviço</dt>
                <dd className="mt-1.5 text-sm font-semibold text-slate-100">{a.service_name}</dd>
              </div>
              <div className="rounded-xl bg-white/[0.035] p-4">
                <dt className="text-xs font-medium text-slate-500">Profissional</dt>
                <dd className="mt-1.5 text-sm font-semibold text-slate-100">{a.professional_name}</dd>
              </div>
            </dl>
          </div>

          <div className="space-y-4 p-5 sm:p-6">
            {a.status === 'pending' ? <Alert tone="info">Sua solicitação foi recebida e está aguardando a aprovação da barbearia. O horário ainda não está confirmado.</Alert> : null}
            {a.status === 'confirmed' ? <Alert tone="info">Seu horário está confirmado. Se precisar alterar seus planos, entre em contato com a barbearia.</Alert> : null}
            {a.status === 'rejected' ? <Alert>Esta solicitação não foi aprovada. Você pode voltar à página da barbearia e escolher outro horário.</Alert> : null}
            {a.status === 'cancelled' || a.status === 'expired' ? <Alert>Esta reserva não está mais ativa. Se desejar, você pode fazer uma nova solicitação.</Alert> : null}
            {cancel.isError ? <Alert>{cancel.error instanceof ApiError ? cancel.error.message : 'Não foi possível cancelar. Tente novamente.'}</Alert> : null}

            {a.can_cancel ? (
              <Button
                variant="secondary"
                className="w-full border-red-300/20 bg-red-500/10 text-red-200 hover:bg-red-500/20"
                loading={cancel.isPending}
                onClick={() => { if (window.confirm('Deseja realmente cancelar esta reserva?')) cancel.mutate(); }}
              >
                Cancelar reserva
              </Button>
            ) : a.status === 'confirmed' ? (
              <p className="rounded-xl border border-white/10 bg-white/[0.025] p-3 text-xs leading-5 text-slate-400">O prazo para cancelamento online terminou. Entre em contato diretamente com a barbearia.</p>
            ) : null}

            <Link to={`/b/${a.barbershop_slug}`} className="flex min-h-12 w-full items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] px-4 text-sm font-semibold text-slate-200 transition hover:border-violet-400/30 hover:bg-violet-500/10 hover:text-white">
              Voltar à página da barbearia
            </Link>
          </div>
        </section>
        <p className="mt-6 text-center text-[11px] text-slate-600">Área do cliente · BarberFlow</p>
      </div>
    </main>
  );
}
