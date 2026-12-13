import { useCallback, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ApiError, publicApi } from '@/features/booking/publicApi';
import { Turnstile } from '@/features/booking/Turnstile';
import { env } from '@/shared/lib/env';
import { brl, formatDateTime, formatTime } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { FullPageMessage } from '@/shared/ui/Screen';

const panel = 'rounded-2xl border border-white/10 bg-[#1c1d1e] shadow-xl shadow-black/10';
const input = 'block min-h-12 w-full rounded-xl border border-white/10 bg-[#252728] px-4 text-sm text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-[#c58a5a] focus:ring-2 focus:ring-[#a96f43]/20';

function StepHeading({ number, title, detail }: { number: string; title: string; detail: string }) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#a96f43]/15 text-sm font-bold text-[#f0d8c1] ring-1 ring-[#c58a5a]/20">{number}</span>
      <div><h2 className="font-semibold text-slate-100">{title}</h2><p className="mt-0.5 text-xs leading-5 text-slate-500">{detail}</p></div>
    </div>
  );
}

export function BookingPage() {
  const { slug = '' } = useParams();
  const shop = useQuery({ queryKey: ['public-shop', slug], queryFn: () => publicApi.barbershop(slug), retry: false });
  const [professionalId, setProfessionalId] = useState('');
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [date, setDate] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState('');
  const onToken = useCallback((t: string | null) => setCaptcha(t), []);

  const professional = shop.data?.professionals.find((p) => p.id === professionalId);
  const selectedServices = professional?.services.filter((s) => serviceIds.includes(s.service_id)) ?? [];
  const totalPrice = selectedServices.reduce((sum, item) => sum + item.price, 0);
  const totalDuration = selectedServices.reduce((sum, item) => sum + item.duration_minutes, 0);
  const toggleService = (id: string) => {
    setServiceIds((current) => current.includes(id) ? current.filter((value) => value !== id) : current.length < 10 ? [...current, id] : current);
    setStartsAt('');
    setDate('');
  };
  const tz = shop.data?.barbershop.timezone ?? 'America/Sao_Paulo';
  const slots = useQuery({
    queryKey: ['public-slots', shop.data?.barbershop.id, professionalId, serviceIds, date],
    queryFn: () => publicApi.slots({ barbershopId: shop.data!.barbershop.id, professionalId, serviceIds, date }),
    enabled: Boolean(shop.data && professionalId && serviceIds.length > 0 && date),
  });
  const create = useMutation({
    mutationFn: () => publicApi.create({
      barbershopId: shop.data!.barbershop.id, professionalId, serviceIds, startsAt, name, phone, whatsappConsent: consent,
      ...(captcha ? { captchaToken: captcha } : {}),
    }),
  });
  const minDate = useMemo(() => new Intl.DateTimeFormat('sv-SE', { timeZone: tz }).format(new Date()), [tz]);
  const captchaUnavailable = !import.meta.env.DEV && !env.VITE_TURNSTILE_SITE_KEY;
  const canSubmit = Boolean(
    startsAt && name.trim().length >= 2 && phone.trim().length >= 8 &&
    !captchaUnavailable && (!env.VITE_TURNSTILE_SITE_KEY || captcha),
  );

  if (shop.isLoading) return <FullPageMessage>Carregando página da barbearia…</FullPageMessage>;
  if (shop.isError || !shop.data) return <FullPageMessage>Barbearia não encontrada ou indisponível.</FullPageMessage>;

  const data = shop.data;
  const mapQuery = data.barbershop.latitude != null && data.barbershop.longitude != null
    ? `${data.barbershop.latitude},${data.barbershop.longitude}`
    : data.barbershop.address ?? '';
  const selectedDateLabel = date ? new Date(date + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' }) : '';
  const step = !professionalId ? 1 : serviceIds.length === 0 ? 2 : !date || !startsAt ? 3 : 4;
  const copyTrackingLink = async (link: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(link);
      setCopyFeedback('Link copiado. Salve-o para acompanhar sua solicitação.');
    } catch {
      setCopyFeedback('Não foi possível copiar automaticamente. Abra o link acima e copie o endereço.');
    }
  };

  if (create.isSuccess) {
    const link = `${window.location.origin}/r/${create.data.accessToken}`;
    return (
      <main className="min-h-screen bg-[#101112] px-4 py-10 text-slate-100">
        <div className="mx-auto max-w-xl">
          <div className={`${panel} overflow-hidden text-center`}>
            <div className="bg-gradient-to-br from-[#a96f43]/30 via-[#a96f43]/10 to-transparent px-6 py-10">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-400/15 text-3xl text-emerald-300 ring-1 ring-emerald-300/20">✓</div>
              <p className="mt-5 text-xs font-bold uppercase tracking-[0.2em] text-[#d6a77e]">Pedido recebido</p>
              <h1 className="mt-2 text-2xl font-bold">Solicitação enviada!</h1>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-400">Seu horário foi solicitado e aguarda a aprovação da barbearia.</p>
            </div>
            <div className="space-y-4 p-6 text-left">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Resumo</p>
                <p className="mt-2 font-semibold text-slate-100">{selectedServices.map((item) => item.name).join(' + ') || 'Serviços selecionados'}</p>
                <p className="mt-1 text-sm text-slate-400">{professional?.display_name} · {formatDateTime(startsAt, tz)}</p>
                {selectedServices.length > 0 ? <p className="mt-2 text-sm font-semibold text-[#f0d8c1]">{brl(totalPrice)}</p> : null}
              </div>
              <Alert tone="info">A solicitação fica reservada temporariamente até {formatTime(create.data.expiresAt, tz)}. Guarde o link abaixo: ele é a única forma de acompanhar ou cancelar sua reserva.</Alert>
              <div>
                <p className="mb-2 text-xs font-semibold text-slate-400">LINK DE ACOMPANHAMENTO</p>
                <a href={link} className="block break-all rounded-xl border border-[#c58a5a]/20 bg-[#a96f43]/10 p-3 text-sm text-[#f0d8c1] underline underline-offset-4">{link}</a>
              </div>
              <Button type="button" className="w-full" onClick={() => void copyTrackingLink(link)}>Copiar link de acompanhamento</Button>
              {copyFeedback ? <p role="status" aria-live="polite" className="text-center text-xs text-slate-400">{copyFeedback}</p> : null}
            </div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#101112] pb-12 text-slate-100">
      <div className="mx-auto max-w-5xl px-4 py-5 sm:px-6 sm:py-8">
        <header className="relative mb-6 overflow-hidden rounded-3xl border border-white/10 bg-[#1c1d1e] shadow-2xl shadow-black/20">
          {data.barbershop.cover_url ? (
            <div className="absolute inset-0"><img src={data.barbershop.cover_url} alt="" className="h-full w-full object-cover opacity-25" /><div className="absolute inset-0 bg-gradient-to-r from-[#151718] via-[#151718]/95 to-[#151718]/60" /></div>
          ) : <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-[#a96f43]/20 via-[#1c1d1e] to-[#151718]" />}
          <div className="relative flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:p-8">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-[#a96f43]/15 text-2xl font-bold text-[#f0d8c1] shadow-lg shadow-black/20">
              {data.barbershop.logo_url ? <img src={data.barbershop.logo_url} alt={data.barbershop.name} className="h-full w-full object-cover" /> : data.barbershop.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#d6a77e]">Agendamento online</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">{data.barbershop.name}</h1>
              {data.barbershop.description ? <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">{data.barbershop.description}</p> : <p className="mt-2 text-sm text-slate-400">Escolha seu serviço, profissional e melhor horário.</p>}
              {data.barbershop.address ? (
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-400">
                  <span className="flex items-center gap-2"><span className="text-[#d6a77e]">⌖</span>{data.barbershop.address}</span>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[#d6a77e] underline underline-offset-4 hover:text-[#f0d8c1]"
                  >
                    Ver no mapa
                  </a>
                </div>
              ) : null}
              {data.barbershop.phone || data.barbershop.instagram_url ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {data.barbershop.phone ? (
                    <>
                      <a
                        href={`https://wa.me/${data.barbershop.phone.replace(/\D/g, '')}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-10 items-center rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
                      >
                        WhatsApp
                      </a>
                      <a
                        href={`tel:${data.barbershop.phone}`}
                        className="inline-flex min-h-10 items-center rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08]"
                      >
                        Ligar
                      </a>
                    </>
                  ) : null}
                  {data.barbershop.instagram_url ? (
                    <a
                      href={data.barbershop.instagram_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-10 items-center rounded-xl border border-[#c58a5a]/20 bg-[#a96f43]/10 px-3 text-xs font-semibold text-[#f0d8c1] transition hover:bg-[#a96f43]/20"
                    >
                      Instagram
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="hidden shrink-0 rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-right sm:block">
              <p className="text-xs text-slate-500">Agendamento</p><p className="mt-1 text-sm font-semibold text-slate-200">Simples e rápido</p><p className="mt-1 text-xs text-[#d6a77e]">Online · 24 horas</p>
            </div>
          </div>
        </header>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="space-y-5">
            <section className={`${panel} p-5 sm:p-6`}>
              <div className="mb-6 flex items-center justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#d6a77e]">Reserve seu horário</p><h2 className="mt-1 text-lg font-semibold">Monte seu agendamento</h2></div>
                <span className="rounded-full border border-[#c58a5a]/20 bg-[#a96f43]/10 px-3 py-1 text-xs font-semibold text-[#f0d8c1]">Etapa {step} de 4</span>
              </div>
              <div className="mb-7 grid grid-cols-4 gap-2" aria-label={`Etapa ${step} de 4`}>
                {[1, 2, 3, 4].map((n) => <div key={n} className={`h-1.5 rounded-full transition ${n <= step ? 'bg-[#c58a5a]' : 'bg-white/10'}`} />)}
              </div>

              <section>
                <StepHeading number="01" title="Escolha o profissional" detail="Selecione quem vai realizar seu atendimento." />
                {data.professionals.length === 0 ? <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-slate-500">Nenhum profissional está disponível para agendamento no momento.</p> : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {data.professionals.map((p) => {
                      const selected = professionalId === p.id;
                      return (
                        <button key={p.id} type="button" aria-pressed={selected}
                          onClick={() => { setProfessionalId(p.id); setServiceIds([]); setStartsAt(''); setDate(''); }}
                          className={`group flex min-h-[88px] items-center gap-3 rounded-2xl border p-3 text-left transition duration-200 hover:-translate-y-0.5 hover:border-[#c58a5a]/50 ${selected ? 'border-[#c58a5a] bg-[#a96f43]/10 ring-2 ring-[#a96f43]/20' : 'border-white/10 bg-white/[0.025]'}`}>
                          <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#30271f] text-lg font-bold text-[#f0d8c1]">{p.avatar_url ? <img src={p.avatar_url} alt="" className="h-full w-full object-cover" /> : p.display_name.slice(0, 1).toUpperCase()}</span>
                          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-100">{p.display_name}</span><span className="mt-1 block line-clamp-2 text-xs leading-5 text-slate-500">{p.bio || `${p.services.length} serviço(s) disponível(is)`}</span></span>
                          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs ${selected ? 'border-[#c58a5a] bg-[#a96f43] text-white' : 'border-white/20 text-transparent'}`}>✓</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              {professional ? <div className="my-7 border-t border-white/10" /> : null}
              {professional ? (
                <section>
                  <StepHeading number="02" title="Escolha os serviços" detail="Selecione um ou mais serviços. O valor e o tempo serão somados." />
                  {professional.services.length === 0 ? <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-slate-500">Este profissional ainda não possui serviços disponíveis.</p> : (
                    <>
                    <p className="mb-3 text-xs text-slate-500">{serviceIds.length} serviço(s) selecionado(s). Você pode combinar até 10.</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {professional.services.map((s) => {
                        const selected = serviceIds.includes(s.service_id);
                        return (
                          <button key={s.service_id} type="button" aria-pressed={selected}
                            onClick={() => toggleService(s.service_id)}
                            className={`rounded-2xl border p-4 text-left transition duration-200 hover:-translate-y-0.5 hover:border-[#c58a5a]/50 ${selected ? 'border-[#c58a5a] bg-[#a96f43]/10 ring-2 ring-[#a96f43]/20' : 'border-white/10 bg-white/[0.025]'}`}>
                            <div className="flex items-start justify-between gap-3"><span className="font-semibold text-slate-100">{s.name}</span><span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs ${selected ? 'border-[#c58a5a] bg-[#a96f43] text-white' : 'border-white/20 text-transparent'}`}>✓</span></div>
                            {s.description ? <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-500">{s.description}</p> : null}
                            <div className="mt-4 flex items-end justify-between gap-2"><span className="text-xs text-slate-500">◷ {s.duration_minutes} min</span><span className="text-lg font-bold text-[#f0d8c1]">{brl(s.price)}</span></div>
                          </button>
                        );
                      })}
                    </div>
                    </>
                  )}
                </section>
              ) : null}

              {selectedServices.length > 0 ? <div className="my-7 border-t border-white/10" /> : null}
              {selectedServices.length > 0 ? (
                <section>
                  <StepHeading number="03" title="Escolha a data e o horário" detail="Os horários são atualizados conforme a disponibilidade." />
                  <label htmlFor="booking-date" className="mb-2 block text-xs font-semibold text-slate-400">DATA DO ATENDIMENTO</label>
                  <input id="booking-date" type="date" min={minDate} className={`${input} max-w-xs`} value={date} onChange={(e) => { setDate(e.target.value); setStartsAt(''); }} />
                  {date ? (
                    <div className="mt-5">
                      <p className="mb-3 text-sm font-medium capitalize text-slate-300">{selectedDateLabel}</p>
                      {slots.isLoading ? <p className="rounded-xl bg-white/[0.03] p-4 text-sm text-slate-500">Buscando horários disponíveis…</p> : null}
                      {slots.isError ? <Alert>Não foi possível buscar os horários. Tente selecionar a data novamente.</Alert> : null}
                      {slots.data && slots.data.slots.length === 0 ? <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-slate-500">Não há horários disponíveis nesta data. Escolha outro dia.</p> : null}
                      {slots.data && slots.data.slots.length > 0 ? <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
                        {slots.data.slots.map((s) => {
                          const selected = startsAt === s.slot_starts_at;
                          return <button key={s.slot_starts_at} type="button" aria-pressed={selected} onClick={() => setStartsAt(s.slot_starts_at)}
                            className={`min-h-12 rounded-xl border text-sm font-semibold transition hover:border-[#c58a5a] hover:bg-[#a96f43]/10 ${selected ? 'border-[#c58a5a] bg-[#a96f43] text-white shadow-lg shadow-black/30' : 'border-white/10 bg-white/[0.03] text-slate-300'}`}>
                            {formatTime(s.slot_starts_at, tz)}
                          </button>;
                        })}
                      </div> : null}
                    </div>
                  ) : <p className="mt-4 text-xs text-slate-500">Selecione uma data para consultar os horários livres.</p>}
                </section>
              ) : null}
            </section>

            {startsAt ? (
              <section className={`${panel} p-5 sm:p-6`}>
                <StepHeading number="04" title="Seus dados" detail="Informe como a barbearia pode confirmar seu horário." />
                <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (canSubmit) create.mutate(); }}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block space-y-2"><span className="text-xs font-semibold text-slate-400">SEU NOME</span><input required minLength={2} id="booking-name" className={input} value={name} autoComplete="name" placeholder="Como podemos te chamar?" onChange={(e) => setName(e.target.value)} /></label>
                    <label className="block space-y-2"><span className="text-xs font-semibold text-slate-400">WHATSAPP COM DDD</span><input required minLength={8} id="booking-phone" type="tel" className={input} value={phone} autoComplete="tel" placeholder="(11) 99999-9999" onChange={(e) => setPhone(e.target.value)} /></label>
                  </div>
                  <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-white/[0.025] p-3 text-xs leading-5 text-slate-400">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#a96f43]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                    <span>Autorizo receber mensagens no WhatsApp sobre esta reserva, como confirmação e lembretes.</span>
                  </label>
                  <Turnstile onToken={onToken} />
                  {captchaUnavailable ? <Alert>Agendamento online temporariamente indisponível: a verificação de segurança ainda não foi configurada.</Alert> : null}
                  {create.isError ? <Alert>{create.error instanceof ApiError ? create.error.message : 'Não foi possível enviar. Tente novamente.'}</Alert> : null}
                  <Button type="submit" className="w-full" disabled={!canSubmit} loading={create.isPending}>Solicitar agendamento <span className="ml-2">→</span></Button>
                  <p className="text-center text-[11px] text-slate-500">Seu horário só estará confirmado após a aprovação da barbearia.</p>
                </form>
              </section>
            ) : null}
          </div>

          <aside className="space-y-4 lg:sticky lg:top-6">
            <section className={`${panel} p-5`}>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#d6a77e]">Seu agendamento</p>
              <h2 className="mt-2 text-lg font-semibold text-slate-100">Resumo da reserva</h2>
              <div className="mt-5 space-y-4">
                <div className="flex gap-3"><span className="text-[#d6a77e]">◉</span><div><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Profissional</p><p className="mt-1 text-sm text-slate-200">{professional?.display_name ?? 'A escolher'}</p></div></div>
                <div className="flex gap-3"><span className="text-[#d6a77e]">✂</span><div><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Serviço</p><p className="mt-1 text-sm text-slate-200">{selectedServices.length ? selectedServices.map((item) => item.name).join(' + ') : 'A escolher'}</p></div></div>
                <div className="flex gap-3"><span className="text-[#d6a77e]">◷</span><div><p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Data e horário</p><p className="mt-1 text-sm capitalize text-slate-200">{startsAt ? formatDateTime(startsAt, tz) : date ? selectedDateLabel : 'A escolher'}</p></div></div>
              </div>
              <div className="my-5 border-t border-white/10" />
              <div className="flex items-center justify-between gap-3"><span className="text-sm text-slate-400">Valor do serviço</span><span className="text-xl font-bold text-[#f0d8c1]">{selectedServices.length ? brl(totalPrice) : '—'}</span></div>
              {selectedServices.length ? <p className="mt-2 text-right text-xs text-slate-500">Duração total: {totalDuration} min</p> : null}
            </section>
            <div className="rounded-2xl border border-[#c58a5a]/15 bg-[#a96f43]/[0.06] p-4">
              <p className="text-sm font-semibold text-[#f0d8c1]">Como funciona?</p>
              <p className="mt-2 text-xs leading-5 text-slate-400">1. Escolha o profissional e um ou mais serviços. 2. Selecione um horário compatível com a duração total. 3. Envie sua solicitação e aguarde a confirmação da barbearia.</p>
            </div>
          </aside>
        </div>
        <footer className="mt-8 text-center text-[11px] text-slate-600">Agendamento online · BarberFlow</footer>
      </div>
    </main>
  );
}
