
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { brl, formatDateTime } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { FullPageMessage } from '@/shared/ui/Screen';

const rowSchema = z.object({
  id: z.string().uuid(), status: z.enum(['pending', 'confirmed']), starts_at: z.string(), ends_at: z.string(),
  service_name_snapshot: z.string(), professional_name_snapshot: z.string(), customer_name_snapshot: z.string(),
  customer_phone_snapshot: z.string(), price_snapshot: z.number(), expires_at: z.string().nullable(), rescheduled_from: z.string().nullable(),
});
type Row = z.infer<typeof rowSchema>;

const ERRORS: Record<string, string> = {
  subscription_not_operational: 'Assinatura não operacional: o painel está bloqueado.',
  slot_unavailable: 'O horário não está mais disponível.',
  invalid_state: 'Esta solicitação mudou de estado. Atualize a lista.',
  original_not_confirmed: 'A reserva original não está mais confirmada.',
  reason_required: 'Informe um motivo (mínimo de 3 caracteres).',
};

const describe = (e: unknown) => {
  const msg = (e as { message?: string }).message ?? '';
  const key = Object.keys(ERRORS).find((k) => msg.includes(k));
  return key ? ERRORS[key]! : 'Não foi possível concluir a ação.';
};

export function RequestsPage() {
  const { active } = useBarbershops();
  const queryClient = useQueryClient();
  const [reasonFor, setReasonFor] = useState<{ id: string; kind: 'reject' | 'cancel' } | null>(null);
  const [reason, setReason] = useState('');
  const tz = active?.barbershop.timezone ?? 'America/Sao_Paulo';

  const list = useQuery({
    queryKey: ['agenda', active?.barbershop.id],
    enabled: Boolean(active),
    queryFn: async (): Promise<Row[]> => {
      const { data, error } = await supabase.from('appointments')
        .select('id,status,starts_at,ends_at,service_name_snapshot,professional_name_snapshot,customer_name_snapshot,customer_phone_snapshot,price_snapshot,expires_at,rescheduled_from')
        .eq('barbershop_id', active!.barbershop.id).in('status', ['pending', 'confirmed'])
        .order('starts_at', { ascending: true });
      if (error) throw error;
      return z.array(rowSchema).parse(data);
    },
  });

  const act = useMutation({
    mutationFn: async (a: { fn: string; args: Record<string, unknown> }) => {
      const { error } = await supabase.rpc(a.fn, a.args);
      if (error) throw error;
    },
    onSuccess: async () => {
      setReasonFor(null);
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['agenda'] });
    },
  });

  if (!active) return <FullPageMessage>Carregando…</FullPageMessage>;

  const now = Date.now();
  const pendingCount = list.data?.filter((r) => r.status === 'pending').length ?? 0;
  const confirmedCount = list.data?.filter((r) => r.status === 'confirmed').length ?? 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <section>
        <p className="text-sm font-medium text-violet-600">GERENCIAMENTO</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl">Agenda</h1>
        <p className="mt-2 text-sm text-slate-500">
          Gerencie solicitações e acompanhe os atendimentos da sua barbearia.
        </p>
      </section>

      <section className="grid grid-cols-2 gap-4">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <p className="text-sm font-medium text-amber-800">Pendentes</p>
          <p className="mt-2 text-3xl font-bold text-amber-900">{pendingCount}</p>
          <p className="mt-1 text-xs text-amber-700">Aguardando aprovação</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
          <p className="text-sm font-medium text-emerald-800">Confirmados</p>
          <p className="mt-2 text-3xl font-bold text-emerald-900">{confirmedCount}</p>
          <p className="mt-1 text-xs text-emerald-700">Agendamentos ativos</p>
        </div>
      </section>

      {act.isError ? <Alert>{describe(act.error)}</Alert> : null}
      {list.isLoading ? <p className="text-sm text-slate-500">Carregando agenda…</p> : null}
      {list.isError ? <Alert>Não foi possível carregar a agenda.</Alert> : null}

      {list.data?.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-12 text-center">
          <p className="text-lg font-semibold text-slate-800">Agenda vazia</p>
          <p className="mt-2 text-sm text-slate-500">
            Nenhuma solicitação ou atendimento confirmado no momento.
          </p>
        </div>
      ) : null}

      <ul className="space-y-4">
        {list.data?.map((r) => {
          const past = new Date(r.starts_at).getTime() <= now;
          const isPending = r.status === 'pending';

          return (
            <li key={r.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Data e horário</p>
                  <p className="mt-1 font-semibold text-slate-900">{formatDateTime(r.starts_at, tz)}</p>
                </div>
                <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                  isPending ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                }`}>
                  {isPending ? 'Pendente' : 'Confirmado'}
                </span>
              </div>

              <div className="space-y-4 p-5">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{r.service_name_snapshot}</h2>
                  <p className="mt-1 text-sm font-semibold text-violet-700">{brl(r.price_snapshot)}</p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Cliente</p>
                    <p className="mt-1 text-sm font-semibold text-slate-800">{r.customer_name_snapshot}</p>
                    <p className="text-sm text-slate-500">{r.customer_phone_snapshot}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500">Profissional</p>
                    <p className="mt-1 text-sm font-semibold text-slate-800">{r.professional_name_snapshot}</p>
                  </div>
                </div>

                {r.rescheduled_from ? (
                  <p className="rounded-xl bg-violet-50 px-3 py-2 text-xs font-medium text-violet-800">
                    Solicitação de reagendamento
                  </p>
                ) : null}

                {r.expires_at ? (
                  <p className="text-xs text-slate-500">
                    Expira às {formatDateTime(r.expires_at, tz)}
                  </p>
                ) : null}

                <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                  {isPending ? (
                    <>
                      <Button loading={act.isPending} onClick={() => act.mutate({
                        fn: 'approve_appointment',
                        args: { p_appointment_id: r.id },
                      })}>
                        Aprovar
                      </Button>
                      <Button variant="secondary" onClick={() => {
                        setReason('');
                        setReasonFor({ id: r.id, kind: 'reject' });
                      }}>
                        Recusar
                      </Button>
                    </>
                  ) : null}

                  {!isPending && past ? (
                    <>
                      <Button onClick={() => act.mutate({
                        fn: 'set_appointment_final_status',
                        args: { p_appointment_id: r.id, p_status: 'completed' },
                      })}>
                        Concluído
                      </Button>
                      <Button variant="secondary" onClick={() => act.mutate({
                        fn: 'set_appointment_final_status',
                        args: { p_appointment_id: r.id, p_status: 'no_show' },
                      })}>
                        Não compareceu
                      </Button>
                    </>
                  ) : null}

                  <Button variant="secondary" onClick={() => {
                    setReason('');
                    setReasonFor({ id: r.id, kind: 'cancel' });
                  }}>
                    Cancelar
                  </Button>
                </div>

                {reasonFor?.id === r.id ? (
                  <form className="space-y-3 rounded-xl bg-slate-50 p-4" onSubmit={(e) => {
                    e.preventDefault();
                    act.mutate(reasonFor.kind === 'reject'
                      ? { fn: 'reject_appointment', args: { p_appointment_id: r.id, p_reason: reason || null } }
                      : { fn: 'cancel_appointment_by_staff', args: { p_appointment_id: r.id, p_reason: reason } });
                  }}>
                    <label className="block text-sm font-semibold text-slate-800" htmlFor={`reason-${r.id}`}>
                      {reasonFor.kind === 'reject' ? 'Motivo da recusa (opcional)' : 'Motivo do cancelamento (obrigatório)'}
                    </label>
                    <input
                      id={`reason-${r.id}`}
                      className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" loading={act.isPending}>Confirmar</Button>
                      <Button type="button" variant="secondary" onClick={() => {
                        setReasonFor(null);
                        setReason('');
                      }}>
                        Voltar
                      </Button>
                    </div>
                  </form>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

