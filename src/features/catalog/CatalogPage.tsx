import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { describeError, parseMoney } from '@/shared/lib/errors';
import { brl } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { FullPageMessage } from '@/shared/ui/Screen';

const input = 'block min-h-11 w-full rounded-xl border border-[#3a3c3d] bg-[#252728] px-3 text-sm text-[#f2f0eb] outline-none transition placeholder:text-[#85817a] focus:border-[#c58a5a] focus:bg-[#1c1d1e] focus:ring-4 focus:ring-[#c58a5a]/15';
const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

const serviceSchema = z.object({
  id: z.string().uuid(), name: z.string(), default_price: z.number(), default_duration_minutes: z.number(), active: z.boolean(),
});
const professionalSchema = z.object({ id: z.string().uuid(), display_name: z.string(), active: z.boolean(), membership_id: z.string().uuid().nullable(), slot_mode: z.enum(['hourly', 'flexible']) });
const psSchema = z.object({ id: z.string().uuid(), service_id: z.string().uuid(), price: z.number(), duration_minutes: z.number(), active: z.boolean() });
const whSchema = z.object({ id: z.string().uuid(), weekday: z.number(), start_time: z.string(), end_time: z.string(), active: z.boolean() });

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 shadow-sm sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight text-[#f2f0eb]">{title}</h2>
      </div>
      {children}
    </section>
  );
}

export function CatalogPage() {
  const { active } = useBarbershops();
  if (!active) return <FullPageMessage>Carregando…</FullPageMessage>;
  if (active.membership.role !== 'owner') return <FullPageMessage>Apenas o proprietário gerencia o catálogo.</FullPageMessage>;
  const shopId = active.barbershop.id;
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <header className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#d6a77e]">Configurações</p>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#f2f0eb] sm:text-3xl">Catálogo e expediente</h1>
          <p className="mt-1 text-sm text-[#918d85]">Gerencie serviços, profissionais e horários da sua barbearia.</p>
        </div>
      </header>
      <ServicesSection shopId={shopId} />
      <ProfessionalsSection shopId={shopId} membershipId={active.membership.id} />
    </div>
  );
}

function ServicesSection({ shopId }: { shopId: string }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [duration, setDuration] = useState('30');
  const list = useQuery({
    queryKey: ['services', shopId],
    queryFn: async () => {
      const { data, error } = await supabase.from('services').select('id,name,default_price,default_duration_minutes,active').eq('barbershop_id', shopId).order('name');
      if (error) throw error;
      return z.array(serviceSchema).parse(data);
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['services', shopId] });
  const add = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('services').insert({ barbershop_id: shopId, name: name.trim(), default_price: parseMoney(price), default_duration_minutes: Number(duration) });
      if (error) throw error;
    },
    onSuccess: async () => { setName(''); setPrice(''); await refresh(); },
  });
  const toggle = useMutation({
    mutationFn: async (s: { id: string; active: boolean }) => {
      const { error } = await supabase.from('services').update({ active: !s.active }).eq('id', s.id);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
  const submit = (e: FormEvent) => { e.preventDefault(); add.mutate(); };
  return (
    <Section title="Serviços">
      {add.isError || toggle.isError ? <Alert>{describeError(add.error ?? toggle.error)}</Alert> : null}
      <form onSubmit={submit} className="grid grid-cols-2 gap-2">
        <div className="col-span-2"><label className="text-sm font-medium" htmlFor="sn">Nome do serviço</label><input id="sn" className={input} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><label className="text-sm font-medium" htmlFor="sp">Preço padrão (R$)</label><input id="sp" inputMode="decimal" className={input} value={price} onChange={(e) => setPrice(e.target.value)} /></div>
        <div><label className="text-sm font-medium" htmlFor="sd">Duração (min)</label><input id="sd" inputMode="numeric" className={input} value={duration} onChange={(e) => setDuration(e.target.value)} /></div>
        <Button type="submit" className="col-span-2" loading={add.isPending} disabled={name.trim().length < 2 || !price}>Adicionar serviço</Button>
      </form>
      <ul className="space-y-2">
        {list.data?.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-2 rounded-xl border border-[#3a3c3d] bg-[#252728] p-4 text-sm">
            <span>{s.name} · {brl(s.default_price)} · {s.default_duration_minutes} min{s.active ? '' : ' (inativo)'}</span>
            <Button variant="secondary" onClick={() => toggle.mutate(s)}>{s.active ? 'Desativar' : 'Ativar'}</Button>
          </li>
        ))}
      </ul>
      {list.data?.length === 0 ? <p className="text-sm text-[#aaa69e]">Nenhum serviço cadastrado.</p> : null}
    </Section>
  );
}

function ProfessionalsSection({ shopId, membershipId }: { shopId: string; membershipId: string }) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [ownName, setOwnName] = useState('');
  const [professionalName, setProfessionalName] = useState('');
  const [email, setEmail] = useState('');
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['professionals', shopId],
    queryFn: async () => {
      const { data, error } = await supabase.from('professionals').select('id,display_name,active,membership_id,slot_mode').eq('barbershop_id', shopId).order('display_name');
      if (error) throw error;
      return z.array(professionalSchema).parse(data);
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['professionals', shopId] });
  const createOwn = useMutation({
    mutationFn: async () => { const { error } = await supabase.rpc('create_owner_professional', { p_barbershop_id: shopId, p_display_name: ownName }); if (error) throw error; },
    onSuccess: async () => { setOwnName(''); await refresh(); },
  });
  const createManual = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('create_manual_professional', { p_barbershop_id: shopId, p_display_name: professionalName.trim() });
      if (error) throw error;
    },
    onSuccess: async () => { setProfessionalName(''); await refresh(); },
  });
  const invite = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('create_barber_invitation', { p_barbershop_id: shopId, p_email: email });
      if (error) throw error;
      return z.string().parse(data);
    },
    onSuccess: (token) => { setInviteLink(`${window.location.origin}/convite/${token}`); setEmail(''); },
  });
  const toggle = useMutation({
    mutationFn: async (p: { id: string; active: boolean }) => { const { error } = await supabase.from('professionals').update({ active: !p.active }).eq('id', p.id); if (error) throw error; },
    onSuccess: refresh,
  });
  const hasOwnProfile = list.data?.some((p) => p.membership_id === membershipId) ?? false;
  return (
    <Section title="Profissionais">
      {createOwn.isError || createManual.isError || invite.isError || toggle.isError ? <Alert>{describeError(createOwn.error ?? createManual.error ?? invite.error ?? toggle.error)}</Alert> : null}
      <form className="space-y-2 rounded-xl border border-[#3a3c3d] bg-[#252728] p-4" onSubmit={(e) => { e.preventDefault(); createManual.mutate(); }}>
        <h3 className="text-sm font-semibold text-[#f2f0eb]">Adicionar profissional</h3>
        <p className="text-xs leading-5 text-[#aaa69e]">Cadastre alguém da equipe sem exigir e-mail ou conta no BarberFlow. Depois configure serviços e horários.</p>
        <label className="text-sm font-medium" htmlFor="professional-name">Nome do profissional</label>
        <input id="professional-name" className={input} value={professionalName} onChange={(e) => setProfessionalName(e.target.value)} placeholder="Ex.: Lucas" maxLength={120} />
        <Button type="submit" loading={createManual.isPending} disabled={professionalName.trim().length < 2}>Adicionar profissional</Button>
      </form>
      {!hasOwnProfile && list.data ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); createOwn.mutate(); }}>
          <label className="text-sm font-medium" htmlFor="on">Atender também? Nome exibido na agenda</label>
          <input id="on" className={input} value={ownName} onChange={(e) => setOwnName(e.target.value)} />
          <Button type="submit" variant="secondary" loading={createOwn.isPending} disabled={ownName.trim().length < 2}>Cadastrar-me como profissional</Button>
        </form>
      ) : null}
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); invite.mutate(); }}>
        <label className="text-sm font-medium" htmlFor="ie">Convidar barbeiro (e-mail)</label>
        <input id="ie" type="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit" variant="secondary" loading={invite.isPending} disabled={!email.includes('@')}>Gerar convite</Button>
      </form>
      {inviteLink ? (
        <Alert tone="info">Envie este link ao barbeiro (vale 72 h, uso único e só para esse e-mail):<br /><span className="break-all font-mono text-xs">{inviteLink}</span></Alert>
      ) : null}
      <ul className="space-y-2">
        {list.data?.map((p) => (
          <li key={p.id} className="rounded-xl border border-[#3a3c3d] bg-[#252728] p-4">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span>{p.display_name}{p.active ? '' : ' (inativo)'}</span>
              <span className="flex gap-2">
                <Button variant="secondary" onClick={() => setSelected(selected === p.id ? null : p.id)}>{selected === p.id ? 'Fechar' : 'Serviços e horários'}</Button>
                <Button variant="secondary" onClick={() => toggle.mutate(p)}>{p.active ? 'Desativar' : 'Ativar'}</Button>
              </span>
            </div>
            {selected === p.id ? <ProfessionalDetail shopId={shopId} professionalId={p.id} slotMode={p.slot_mode} /> : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ProfessionalDetail({ shopId, professionalId, slotMode }: { shopId: string; professionalId: string; slotMode: 'hourly' | 'flexible' }) {
  const qc = useQueryClient();
  const [svc, setSvc] = useState('');
  const [price, setPrice] = useState('');
  const [duration, setDuration] = useState('');
  const [weekday, setWeekday] = useState('1');
  const [workStart, setWorkStart] = useState('09:00');
  const [workEnd, setWorkEnd] = useState('18:00');
  const [breakStart, setBreakStart] = useState('');
  const [breakEnd, setBreakEnd] = useState('');
  const [hoursValidationError, setHoursValidationError] = useState('');

  const services = useQuery({
    queryKey: ['services', shopId],
    queryFn: async () => {
      const { data, error } = await supabase.from('services').select('id,name,default_price,default_duration_minutes,active').eq('barbershop_id', shopId).order('name');
      if (error) throw error;
      return z.array(serviceSchema).parse(data);
    },
  });
  const ps = useQuery({
    queryKey: ['ps', professionalId],
    queryFn: async () => {
      const { data, error } = await supabase.from('professional_services').select('id,service_id,price,duration_minutes,active').eq('professional_id', professionalId);
      if (error) throw error;
      return z.array(psSchema).parse(data);
    },
  });
  const wh = useQuery({
    queryKey: ['wh', professionalId],
    queryFn: async () => {
      const { data, error } = await supabase.from('working_hours').select('id,weekday,start_time,end_time,active').eq('professional_id', professionalId).order('weekday').order('start_time');
      if (error) throw error;
      return z.array(whSchema).parse(data);
    },
  });

  const addPs = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('professional_services').insert({ barbershop_id: shopId, professional_id: professionalId, service_id: svc, price: parseMoney(price), duration_minutes: Number(duration) });
      if (error) throw error;
    },
    onSuccess: async () => { setSvc(''); await qc.invalidateQueries({ queryKey: ['ps', professionalId] }); },
  });
  const togglePs = useMutation({
    mutationFn: async (r: { id: string; active: boolean }) => { const { error } = await supabase.from('professional_services').update({ active: !r.active }).eq('id', r.id); if (error) throw error; },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ps', professionalId] }),
  });
  const addWh = useMutation({
    mutationFn: async () => {
      const entries = [{
        barbershop_id: shopId,
        professional_id: professionalId,
        weekday: Number(weekday),
        start_time: workStart,
        end_time: breakStart || workEnd,
      }];
      if (breakStart && breakEnd) {
        entries.push({
          barbershop_id: shopId,
          professional_id: professionalId,
          weekday: Number(weekday),
          start_time: breakEnd,
          end_time: workEnd,
        });
      }
      const { error } = await supabase.from('working_hours').insert(entries);
      if (error) throw error;
    },
    onSuccess: async () => {
      setBreakStart('');
      setBreakEnd('');
      await qc.invalidateQueries({ queryKey: ['wh', professionalId] });
    },
  });
  const toggleWh = useMutation({
    mutationFn: async (r: { id: string; active: boolean }) => { const { error } = await supabase.from('working_hours').update({ active: !r.active }).eq('id', r.id); if (error) throw error; },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['wh', professionalId] }),
  });

  const assigned = new Set(ps.data?.map((r) => r.service_id));
  const available = services.data?.filter((s) => s.active && !assigned.has(s.id)) ?? [];
  const nameOf = (id: string) => services.data?.find((s) => s.id === id)?.name ?? '—';
  const slotModeMutation = useMutation({
    mutationFn: async (mode: 'hourly' | 'flexible') => {
      const { error } = await supabase.from('professionals').update({ slot_mode: mode }).eq('id', professionalId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['professionals', shopId] }),
  });

  const err = addPs.error ?? togglePs.error ?? addWh.error ?? toggleWh.error ?? slotModeMutation.error;

  return (
    <div className="mt-4 space-y-6 border-t border-[#3a3c3d] pt-5">
      {err ? <Alert>{describeError(err)}</Alert> : null}
      <div className="space-y-3 rounded-xl bg-[#252728] p-4">
        <h3 className="text-sm font-semibold text-[#f2f0eb]">Frequência dos horários</h3>
        <p className="text-sm text-[#aaa69e]">
          Padrão: horários a cada 1 hora. Flexível: horários conforme a duração de cada serviço.
        </p>
        <select
          aria-label="Frequência dos horários"
          className={input}
          value={slotMode}
          onChange={(e) => slotModeMutation.mutate(e.target.value as 'hourly' | 'flexible')}
          disabled={slotModeMutation.isPending}
        >
          <option value="hourly">Padrão — a cada 1 hora</option>
          <option value="flexible">Flexível — conforme duração do serviço</option>
        </select>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Serviços e preços deste profissional</h3>
        <ul className="space-y-1 text-sm">
          {ps.data?.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2">
              <span>{nameOf(r.service_id)} · {brl(r.price)} · {r.duration_minutes} min{r.active ? '' : ' (inativo)'}</span>
              <Button variant="secondary" onClick={() => togglePs.mutate(r)}>{r.active ? 'Desativar' : 'Ativar'}</Button>
            </li>
          ))}
        </ul>
        {available.length > 0 ? (
          <form className="grid grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); addPs.mutate(); }}>
            <select aria-label="Serviço" className={`${input} col-span-2`} value={svc} onChange={(e) => {
              setSvc(e.target.value);
              const s = services.data?.find((x) => x.id === e.target.value);
              if (s) { setPrice(String(s.default_price).replace('.', ',')); setDuration(String(s.default_duration_minutes)); }
            }}>
              <option value="">Escolha um serviço</option>
              {available.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <input aria-label="Preço" inputMode="decimal" className={input} value={price} onChange={(e) => setPrice(e.target.value)} />
            <input aria-label="Duração em minutos" inputMode="numeric" className={input} value={duration} onChange={(e) => setDuration(e.target.value)} />
            <Button type="submit" className="col-span-2" loading={addPs.isPending} disabled={!svc || !price || !duration}>Vincular serviço</Button>
          </form>
        ) : null}
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Expediente (vários intervalos por dia; pausa = intervalo vazio entre dois)</h3>
        <ul className="space-y-1 text-sm">
          {wh.data?.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2">
              <span>{WEEKDAYS[r.weekday]} · {r.start_time.slice(0, 5)}–{r.end_time.slice(0, 5)}{r.active ? '' : ' (inativo)'}</span>
              <Button variant="secondary" onClick={() => toggleWh.mutate(r)}>{r.active ? 'Desativar' : 'Ativar'}</Button>
            </li>
          ))}
        </ul>
        <div className="rounded-xl border border-[#3a3c3d] bg-[#1c1d1e] p-4">
          <h4 className="text-sm font-semibold text-[#f2f0eb]">Definir expediente e pausa</h4>
          <p className="mt-1 text-xs leading-5 text-[#918d85]">
            Informe o horário de trabalho. A pausa é opcional; quando preenchida, o sistema divide o expediente em dois períodos de atendimento.
          </p>
          <form className="mt-3 grid grid-cols-2 gap-2" onSubmit={(e) => {
            e.preventDefault();
            setHoursValidationError('');
            const hasBreak = Boolean(breakStart || breakEnd);
            if (hasBreak && (!breakStart || !breakEnd || !(workStart < breakStart && breakStart < breakEnd && breakEnd < workEnd))) {
              setHoursValidationError('A pausa precisa ter início e fim, ficar dentro do expediente e ter duração maior que zero.');
              return;
            }
            if (!(workStart < workEnd)) {
              setHoursValidationError('O fim do expediente precisa ser depois do início.');
              return;
            }
            addWh.mutate();
          }}>
            <label className="col-span-2 text-xs font-medium text-[#aaa69e]" htmlFor={`weekday-${professionalId}`}>Dia da semana</label>
            <select id={`weekday-${professionalId}`} aria-label="Dia da semana" className={`${input} col-span-2`} value={weekday} onChange={(e) => setWeekday(e.target.value)}>
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
            <label className="text-xs font-medium text-[#aaa69e]" htmlFor={`work-start-${professionalId}`}>Início do expediente</label>
            <label className="text-xs font-medium text-[#aaa69e]" htmlFor={`work-end-${professionalId}`}>Fim do expediente</label>
            <input id={`work-start-${professionalId}`} aria-label="Início do expediente" type="time" className={input} value={workStart} onChange={(e) => setWorkStart(e.target.value)} required />
            <input id={`work-end-${professionalId}`} aria-label="Fim do expediente" type="time" className={input} value={workEnd} onChange={(e) => setWorkEnd(e.target.value)} required />
            <label className="text-xs font-medium text-[#aaa69e]" htmlFor={`break-start-${professionalId}`}>Início da pausa (opcional)</label>
            <label className="text-xs font-medium text-[#aaa69e]" htmlFor={`break-end-${professionalId}`}>Fim da pausa (opcional)</label>
            <input id={`break-start-${professionalId}`} aria-label="Início da pausa" type="time" className={input} value={breakStart} onChange={(e) => setBreakStart(e.target.value)} />
            <input id={`break-end-${professionalId}`} aria-label="Fim da pausa" type="time" className={input} value={breakEnd} onChange={(e) => setBreakEnd(e.target.value)} />
            {hoursValidationError ? <p className="col-span-2 text-xs text-red-600" role="alert">{hoursValidationError}</p> : null}
            <Button type="submit" className="col-span-2" loading={addWh.isPending}>Salvar expediente do dia</Button>
          </form>
          <p className="mt-2 text-xs leading-5 text-[#918d85]">
            Se já houver horários ativos neste dia, desative os intervalos antigos antes de cadastrar o novo expediente para evitar sobreposição.
          </p>
        </div>
      </div>
    </div>
  );
}
