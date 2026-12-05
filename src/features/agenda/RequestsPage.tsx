import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { brl, formatDateTime, formatTime } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { FullPageMessage } from '@/shared/ui/Screen';

const rowSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['pending', 'confirmed', 'rejected', 'cancelled', 'expired', 'completed', 'no_show']),
  starts_at: z.string(), ends_at: z.string(),
  service_name_snapshot: z.string(), professional_name_snapshot: z.string(),
  customer_name_snapshot: z.string(), customer_phone_snapshot: z.string(),
  price_snapshot: z.number(), expires_at: z.string().nullable(), rescheduled_from: z.string().nullable(),
});
type Row = z.infer<typeof rowSchema>;
type ViewMode = 'day' | 'week' | 'month';
type StatusFilter = 'active' | 'all' | Row['status'];

const ERRORS: Record<string, string> = {
  subscription_not_operational: 'Assinatura não operacional: o painel está bloqueado.',
  slot_unavailable: 'O horário não está mais disponível.',
  invalid_state: 'Este agendamento mudou de estado. Atualize a lista.',
  original_not_confirmed: 'A reserva original não está mais confirmada.',
  reason_required: 'Informe um motivo (mínimo de 3 caracteres).',
};
const describe = (e: unknown) => {
  const msg = (e as { message?: string }).message ?? '';
  const key = Object.keys(ERRORS).find((k) => msg.includes(k));
  return key ? ERRORS[key]! : 'Não foi possível concluir a ação.';
};
const pad = (n: number) => String(n).padStart(2, '0');
const dateKey = (date: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};
const shiftDate = (key: string, days: number) => {
  const date = new Date(`${key}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
};
const mondayOf = (key: string) => {
  const day = new Date(`${key}T12:00:00Z`).getUTCDay();
  return shiftDate(key, day === 0 ? -6 : 1 - day);
};
const monthStart = (key: string) => `${key.slice(0, 7)}-01`;
const monthEnd = (key: string) => {
  const d = new Date(`${monthStart(key)}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
const labelDate = (key: string, options: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'long', year: 'numeric' }) =>
  new Date(`${key}T12:00:00`).toLocaleDateString('pt-BR', options);
const statusLabel: Record<Row['status'], string> = {
  pending: 'Pendente', confirmed: 'Confirmado', rejected: 'Recusado',
  cancelled: 'Cancelado', expired: 'Expirado', completed: 'Concluído', no_show: 'Não compareceu',
};
const statusStyle: Record<Row['status'], string> = {
  pending: 'bg-amber-100 text-amber-800', confirmed: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-rose-100 text-rose-800', cancelled: 'bg-[#303334] text-[#aaa69e]',
  expired: 'bg-[#303334] text-[#aaa69e]', completed: 'bg-sky-100 text-sky-800',
  no_show: 'bg-orange-100 text-orange-800',
};

export function RequestsPage() {
  const { active } = useBarbershops();
  const queryClient = useQueryClient();
  const tz = active?.barbershop.timezone ?? 'America/Sao_Paulo';
  const [mode, setMode] = useState<ViewMode>('week');
  const [selectedDate, setSelectedDate] = useState(() => dateKey(new Date(), tz));
  useEffect(() => {
    setSelectedDate(dateKey(new Date(), tz));
  }, [tz]);
  const [professionalFilter, setProfessionalFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');
  const [reasonFor, setReasonFor] = useState<{ id: string; kind: 'reject' | 'cancel' } | null>(null);
  const [reason, setReason] = useState('');

  const list = useQuery({
    queryKey: ['agenda', active?.barbershop.id],
    enabled: Boolean(active),
    queryFn: async (): Promise<Row[]> => {
      const { data, error } = await supabase.from('appointments')
        .select('id,status,starts_at,ends_at,service_name_snapshot,professional_name_snapshot,customer_name_snapshot,customer_phone_snapshot,price_snapshot,expires_at,rescheduled_from')
        .eq('barbershop_id', active!.barbershop.id)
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

  const allRows = list.data ?? [];
  const professionals = useMemo(
    () => [...new Set(allRows.map((r) => r.professional_name_snapshot))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [allRows],
  );
  const range = useMemo(() => {
    if (mode === 'day') return { start: selectedDate, end: selectedDate };
    if (mode === 'week') {
      const start = mondayOf(selectedDate);
      return { start, end: shiftDate(start, 6) };
    }
    return { start: monthStart(selectedDate), end: monthEnd(selectedDate) };
  }, [mode, selectedDate]);
  const periodRows = useMemo(() => allRows.filter((r) => {
    const key = dateKey(new Date(r.starts_at), tz);
    const statusMatches = statusFilter === 'all' || (statusFilter === 'active'
      ? r.status === 'pending' || r.status === 'confirmed'
      : r.status === statusFilter);
    return key >= range.start && key <= range.end && statusMatches &&
      (professionalFilter === 'all' || r.professional_name_snapshot === professionalFilter);
  }), [allRows, range, statusFilter, professionalFilter, tz]);
  const selectedRows = useMemo(() => allRows.filter((r) =>
    dateKey(new Date(r.starts_at), tz) === selectedDate &&
    (statusFilter === 'all' || (statusFilter === 'active'
      ? r.status === 'pending' || r.status === 'confirmed'
      : r.status === statusFilter)) &&
    (professionalFilter === 'all' || r.professional_name_snapshot === professionalFilter),
  ), [allRows, selectedDate, statusFilter, professionalFilter, tz]);
  const pendingCount = allRows.filter((r) => r.status === 'pending').length;
  const confirmedCount = allRows.filter((r) => r.status === 'confirmed').length;
  const changePeriod = (direction: number) => {
    const amount = mode === 'day' ? 1 : mode === 'week' ? 7 : 0;
    if (amount) setSelectedDate((current) => shiftDate(current, amount * direction));
    else {
      const d = new Date(`${selectedDate}T12:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + direction);
      setSelectedDate(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`);
    }
  };
  const periodLabel = mode === 'day'
    ? labelDate(selectedDate)
    : mode === 'week'
      ? `${labelDate(range.start, { day: '2-digit', month: 'short' })} – ${labelDate(range.end, { day: '2-digit', month: 'short', year: 'numeric' })}`
      : labelDate(selectedDate, { month: 'long', year: 'numeric' });

  if (!active) return <FullPageMessage>Carregando…</FullPageMessage>;

  const renderAppointment = (r: Row) => {
    const past = new Date(r.starts_at).getTime() <= Date.now();
    const isPending = r.status === 'pending';
    const isConfirmed = r.status === 'confirmed';
    return (
      <li key={r.id} className="overflow-hidden rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#3a3c3d] px-5 py-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[#918d85]">Data e horário</p>
            <p className="mt-1 font-semibold text-[#f2f0eb]">{formatDateTime(r.starts_at, tz)} – {formatTime(r.ends_at, tz)}</p>
          </div>
          <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${statusStyle[r.status]}`}>{statusLabel[r.status]}</span>
        </div>
        <div className="space-y-4 p-5">
          <div>
            <h2 className="text-lg font-bold text-[#f2f0eb]">{r.service_name_snapshot}</h2>
            <p className="mt-1 text-sm font-semibold text-[#d6a77e]">{brl(r.price_snapshot)}</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><p className="text-xs font-medium text-[#918d85]">Cliente</p><p className="mt-1 text-sm font-semibold text-[#e3e0d9]">{r.customer_name_snapshot}</p><p className="text-sm text-[#918d85]">{r.customer_phone_snapshot}</p></div>
            <div><p className="text-xs font-medium text-[#918d85]">Profissional</p><p className="mt-1 text-sm font-semibold text-[#e3e0d9]">{r.professional_name_snapshot}</p></div>
          </div>
          {r.rescheduled_from ? <p className="rounded-xl bg-[#30271f] px-3 py-2 text-xs font-medium text-violet-800">Solicitação de reagendamento</p> : null}
          {r.expires_at && isPending ? <p className="text-xs text-[#918d85]">Expira às {formatDateTime(r.expires_at, tz)}</p> : null}
          {isPending || isConfirmed ? (
            <div className="flex flex-wrap gap-2 border-t border-[#3a3c3d] pt-4">
              {isPending ? <>
                <Button loading={act.isPending} onClick={() => act.mutate({ fn: 'approve_appointment', args: { p_appointment_id: r.id } })}>Aprovar</Button>
                <Button variant="secondary" onClick={() => { setReason(''); setReasonFor({ id: r.id, kind: 'reject' }); }}>Recusar</Button>
              </> : null}
              {isConfirmed && past ? <>
                <Button onClick={() => act.mutate({ fn: 'set_appointment_final_status', args: { p_appointment_id: r.id, p_status: 'completed' } })}>Concluído</Button>
                <Button variant="secondary" onClick={() => act.mutate({ fn: 'set_appointment_final_status', args: { p_appointment_id: r.id, p_status: 'no_show' } })}>Não compareceu</Button>
              </> : null}
              <Button variant="secondary" onClick={() => { setReason(''); setReasonFor({ id: r.id, kind: 'cancel' }); }}>Cancelar</Button>
            </div>
          ) : null}
          {reasonFor?.id === r.id ? (
            <form className="space-y-3 rounded-xl bg-[#252728] p-4" onSubmit={(e) => {
              e.preventDefault();
              act.mutate(reasonFor.kind === 'reject'
                ? { fn: 'reject_appointment', args: { p_appointment_id: r.id, p_reason: reason || null } }
                : { fn: 'cancel_appointment_by_staff', args: { p_appointment_id: r.id, p_reason: reason } });
            }}>
              <label className="block text-sm font-semibold text-[#e3e0d9]" htmlFor={`reason-${r.id}`}>
                {reasonFor.kind === 'reject' ? 'Motivo da recusa (opcional)' : 'Motivo do cancelamento (obrigatório)'}
              </label>
              <input id={`reason-${r.id}`} className="min-h-11 w-full rounded-xl border border-[#3a3c3d] bg-[#1c1d1e] px-3 text-sm outline-none focus:border-[#c58a5a] focus:ring-2 focus:ring-violet-100" value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" loading={act.isPending} disabled={reasonFor.kind === 'cancel' && reason.trim().length < 3}>Confirmar</Button>
                <Button type="button" variant="secondary" onClick={() => { setReasonFor(null); setReason(''); }}>Voltar</Button>
              </div>
            </form>
          ) : null}
        </div>
      </li>
    );
  };

  const monthCells = (() => {
    const first = monthStart(selectedDate);
    const offset = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
    const count = Number(monthEnd(selectedDate).slice(8, 10));
    return Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, index) => {
      const day = index - offset + 1;
      return day < 1 || day > count ? null : `${selectedDate.slice(0, 7)}-${pad(day)}`;
    });
  })();

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <section>
        <p className="text-sm font-medium text-[#d6a77e]">GERENCIAMENTO</p>
        <h1 className="mt-1 text-2xl font-bold text-[#f2f0eb] sm:text-3xl">Agenda</h1>
        <p className="mt-2 text-sm text-[#918d85]">Visualize os atendimentos, filtre por profissional e gerencie as solicitações.</p>
      </section>

      <section className="grid grid-cols-2 gap-4">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5"><p className="text-sm font-medium text-amber-800">Pendentes</p><p className="mt-2 text-3xl font-bold text-amber-900">{pendingCount}</p><p className="mt-1 text-xs text-amber-700">Aguardando aprovação</p></div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5"><p className="text-sm font-medium text-emerald-800">Confirmados</p><p className="mt-2 text-3xl font-bold text-emerald-900">{confirmedCount}</p><p className="mt-1 text-xs text-emerald-700">Agendamentos ativos</p></div>
      </section>

      {act.isError ? <Alert>{describe(act.error)}</Alert> : null}
      {list.isError ? <Alert>Não foi possível carregar a agenda.</Alert> : null}
      {list.isLoading ? <p className="text-sm text-[#918d85]">Carregando agenda…</p> : null}

      <section className="space-y-4 rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex rounded-xl bg-[#303334] p-1">
            {(['day', 'week', 'month'] as const).map((item) => (
              <button key={item} type="button" onClick={() => setMode(item)} className={`rounded-lg px-3 py-2 text-sm font-semibold transition ${mode === item ? 'bg-[#1c1d1e] text-[#d6a77e] shadow-sm' : 'text-[#918d85] hover:text-[#e3e0d9]'}`}>
                {item === 'day' ? 'Dia' : item === 'week' ? 'Semana' : 'Mês'}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => changePeriod(-1)} className="rounded-lg border border-[#3a3c3d] px-3 py-2 text-[#d0ccc4] hover:bg-[#252728]" aria-label="Período anterior">‹</button>
            <strong className="min-w-36 text-center text-sm capitalize text-[#e3e0d9]">{periodLabel}</strong>
            <button type="button" onClick={() => changePeriod(1)} className="rounded-lg border border-[#3a3c3d] px-3 py-2 text-[#d0ccc4] hover:bg-[#252728]" aria-label="Próximo período">›</button>
            <button type="button" onClick={() => setSelectedDate(dateKey(new Date(), tz))} className="rounded-lg border border-[#76543b] px-3 py-2 text-xs font-semibold text-[#d6a77e] hover:bg-[#30271f]">Hoje</button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-semibold text-[#aaa69e]">Profissional
            <select value={professionalFilter} onChange={(e) => setProfessionalFilter(e.target.value)} className="mt-1 block min-h-11 w-full rounded-xl border border-[#3a3c3d] bg-[#1c1d1e] px-3 text-sm font-normal text-[#e3e0d9]">
              <option value="all">Todos os profissionais</option>
              {professionals.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-[#aaa69e]">Situação
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} className="mt-1 block min-h-11 w-full rounded-xl border border-[#3a3c3d] bg-[#1c1d1e] px-3 text-sm font-normal text-[#e3e0d9]">
              <option value="active">Pendentes e confirmados</option>
              <option value="all">Todas as situações</option>
              {Object.entries(statusLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>

        {mode === 'month' ? (
          <div>
            <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-[#918d85]">
              {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((d) => <div key={d} className="py-2">{d}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {monthCells.map((key, index) => {
                const count = key ? allRows.filter((r) => dateKey(new Date(r.starts_at), tz) === key &&
                  (statusFilter === 'all' || (statusFilter === 'active' ? r.status === 'pending' || r.status === 'confirmed' : r.status === statusFilter)) &&
                  (professionalFilter === 'all' || r.professional_name_snapshot === professionalFilter)).length : 0;
                return key ? (
                  <button key={key} type="button" onClick={() => setSelectedDate(key)} className={`min-h-16 rounded-xl border p-1 text-left transition sm:min-h-20 sm:p-2 ${selectedDate === key ? 'border-violet-500 bg-[#30271f] ring-1 ring-violet-300' : 'border-[#3a3c3d] hover:border-[#76543b] hover:bg-[#252728]'}`}>
                    <span className="text-xs font-semibold text-[#d0ccc4]">{Number(key.slice(8, 10))}</span>
                    {count > 0 ? <span className="mt-1 block rounded-md bg-[#3a2d22] px-1 py-1 text-center text-[10px] font-bold text-[#d6a77e]">{count} {count === 1 ? 'agenda' : 'agendas'}</span> : null}
                  </button>
                ) : <div key={`empty-${index}`} className="min-h-16 sm:min-h-20" />;
              })}
            </div>
            <p className="mt-2 text-xs text-[#918d85]">Selecione um dia para ver os detalhes dos atendimentos.</p>
          </div>
        ) : null}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-[#f2f0eb]">{mode === 'month' ? `Atendimentos de ${labelDate(selectedDate, { day: '2-digit', month: 'long' })}` : 'Atendimentos do período'}</h2>
          <span className="text-xs text-[#918d85]">{(mode === 'month' ? selectedRows : periodRows).length} registro(s)</span>
        </div>
        {mode === 'month' ? (
          selectedRows.length ? <ul className="space-y-4">{selectedRows.map(renderAppointment)}</ul> :
            <div className="rounded-2xl border border-dashed border-[#484a4b] bg-[#1c1d1e] px-5 py-10 text-center text-sm text-[#918d85]">Nenhum atendimento neste dia.</div>
        ) : periodRows.length ? (
          <ul className="space-y-4">{periodRows.map(renderAppointment)}</ul>
        ) : (
          <div className="rounded-2xl border border-dashed border-[#484a4b] bg-[#1c1d1e] px-5 py-10 text-center text-sm text-[#918d85]">Nenhum atendimento encontrado neste período com os filtros selecionados.</div>
        )}
      </section>
    </div>
  );
}
