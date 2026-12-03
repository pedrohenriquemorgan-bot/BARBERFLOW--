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

export function BookingPage() {
  const { slug = '' } = useParams();
  const shop = useQuery({ queryKey: ['public-shop', slug], queryFn: () => publicApi.barbershop(slug), retry: false });
  const [professionalId, setProfessionalId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [date, setDate] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const onToken = useCallback((t: string | null) => setCaptcha(t), []);

  const professional = shop.data?.professionals.find((p) => p.id === professionalId);
  const service = professional?.services.find((s) => s.service_id === serviceId);
  const tz = shop.data?.barbershop.timezone ?? 'America/Sao_Paulo';

  const slots = useQuery({
    queryKey: ['public-slots', shop.data?.barbershop.id, professionalId, serviceId, date],
    queryFn: () => publicApi.slots({ barbershopId: shop.data!.barbershop.id, professionalId, serviceId, date }),
    enabled: Boolean(shop.data && professionalId && serviceId && date),
  });

  const create = useMutation({
    mutationFn: () => publicApi.create({
      barbershopId: shop.data!.barbershop.id, professionalId, serviceId, startsAt, name, phone, whatsappConsent: consent,
      ...(captcha ? { captchaToken: captcha } : {}),
    }),
  });

  const minDate = useMemo(() => new Date().toISOString().slice(0, 10), []);

  if (shop.isLoading) return <FullPageMessage>Carregando…</FullPageMessage>;
  if (shop.isError || !shop.data) return <FullPageMessage>Barbearia não encontrada ou indisponível.</FullPageMessage>;

  if (create.isSuccess) {
    const link = `${window.location.origin}/r/${create.data.accessToken}`;
    return (
      <main className="mx-auto max-w-md space-y-4 px-4 py-8">
        <h1 className="text-2xl font-semibold">Solicitação enviada</h1>
        <Alert tone="info">
          Sua solicitação ainda depende de aprovação do profissional e fica reservada até {formatTime(create.data.expiresAt, tz)}.
          Guarde o link abaixo: é a única forma de acompanhar ou cancelar sua reserva.
        </Alert>
        <a href={link} className="block break-all rounded-md border border-slate-300 p-3 text-sm text-brand-700 underline">{link}</a>
      </main>
    );
  }

  const canSubmit = Boolean(startsAt && name.trim().length >= 2 && phone.trim().length >= 8 && (!env.VITE_TURNSTILE_SITE_KEY || captcha));
  const field = 'block min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-base';

  return (
    <main className="mx-auto max-w-md space-y-5 px-4 py-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">{shop.data.barbershop.name}</h1>
        {shop.data.barbershop.address ? <p className="text-sm text-slate-600">{shop.data.barbershop.address}</p> : null}
        {shop.data.barbershop.description ? <p className="mt-2 text-sm text-slate-700">{shop.data.barbershop.description}</p> : null}
      </header>

      <div className="space-y-1">
        <label htmlFor="pro" className="text-sm font-medium">Profissional</label>
        <select id="pro" className={field} value={professionalId} onChange={(e) => { setProfessionalId(e.target.value); setServiceId(''); setStartsAt(''); }}>
          <option value="">Selecione</option>
          {shop.data.professionals.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}
        </select>
      </div>

      {professional ? (
        <div className="space-y-1">
          <label htmlFor="svc" className="text-sm font-medium">Serviço</label>
          <select id="svc" className={field} value={serviceId} onChange={(e) => { setServiceId(e.target.value); setStartsAt(''); }}>
            <option value="">Selecione</option>
            {professional.services.map((s) => (
              <option key={s.service_id} value={s.service_id}>{s.name} — {brl(s.price)} ({s.duration_minutes} min)</option>
            ))}
          </select>
        </div>
      ) : null}

      {service ? (
        <div className="space-y-1">
          <label htmlFor="date" className="text-sm font-medium">Data</label>
          <input id="date" type="date" min={minDate} className={field} value={date} onChange={(e) => { setDate(e.target.value); setStartsAt(''); }} />
        </div>
      ) : null}

      {service && date ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Horários disponíveis</legend>
          {slots.isLoading ? <p className="text-sm text-slate-600">Buscando horários…</p> : null}
          {slots.isError ? <Alert>Não foi possível buscar os horários.</Alert> : null}
          {slots.data && slots.data.slots.length === 0 ? <p className="text-sm text-slate-600">Nenhum horário disponível nesta data.</p> : null}
          <div className="grid grid-cols-4 gap-2">
            {slots.data?.slots.map((s) => (
              <button key={s.slot_starts_at} type="button" aria-pressed={startsAt === s.slot_starts_at}
                onClick={() => setStartsAt(s.slot_starts_at)}
                className={`min-h-11 rounded-md border text-sm ${startsAt === s.slot_starts_at ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white'}`}>
                {formatTime(s.slot_starts_at, tz)}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}

      {startsAt ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (canSubmit) create.mutate(); }}>
          <p className="text-sm text-slate-700">Horário escolhido: {formatDateTime(startsAt, tz)}</p>
          <div className="space-y-1">
            <label htmlFor="name" className="text-sm font-medium">Seu nome</label>
            <input id="name" className={field} value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1">
            <label htmlFor="phone" className="text-sm font-medium">WhatsApp com DDD</label>
            <input id="phone" type="tel" className={field} value={phone} autoComplete="tel" onChange={(e) => setPhone(e.target.value)} />
          </div>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" className="mt-1 h-5 w-5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            Autorizo receber mensagens no WhatsApp sobre esta reserva (confirmação e lembretes).
          </label>
          <Turnstile onToken={onToken} />
          {create.isError ? <Alert>{create.error instanceof ApiError ? create.error.message : 'Não foi possível enviar. Tente novamente.'}</Alert> : null}
          <Button type="submit" className="w-full" disabled={!canSubmit} loading={create.isPending}>Solicitar horário</Button>
        </form>
      ) : null}
    </main>
  );
}
