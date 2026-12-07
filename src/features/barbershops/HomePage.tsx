
import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { getSubscriptionAccess } from '@/features/barbershops/api';
import type { SubscriptionAccess } from '@/features/barbershops/api';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { Alert } from '@/shared/ui/Alert';
import { supabase } from '@/shared/lib/supabase';
import { describeError } from '@/shared/lib/errors';
import { FullPageMessage } from '@/shared/ui/Screen';

const ROLE_LABEL = { owner: 'Proprietário', barber: 'Barbeiro' } as const;
const STATUS_LABEL = { active: 'Ativa', suspended: 'Suspensa', closed: 'Encerrada' } as const;

const professionalSlotSchema = z.object({
  id: z.string().uuid(),
  slot_mode: z.enum(['hourly', 'flexible']),
});

function BarberSlotPreference({ membershipId }: { membershipId: string }) {
  const qc = useQueryClient();

  const profile = useQuery({
    queryKey: ['own-professional-slot-mode', membershipId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('professionals')
        .select('id,slot_mode')
        .eq('membership_id', membershipId)
        .maybeSingle();

      if (error) throw error;
      return data ? professionalSlotSchema.parse(data) : null;
    },
  });

  const update = useMutation({
    mutationFn: async (mode: 'hourly' | 'flexible') => {
      if (!profile.data) throw new Error('Perfil profissional não encontrado.');
      const { error } = await supabase
        .from('professionals')
        .update({ slot_mode: mode })
        .eq('id', profile.data.id);

      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['own-professional-slot-mode', membershipId] });
    },
  });

  return (
    <section className="rounded-2xl border border-white/10 bg-[#141414] p-5 shadow-sm" aria-labelledby="slot-preference">
      <h2 id="slot-preference" className="text-base font-semibold text-white">
        Minha frequência de horários
      </h2>
      <p className="mt-2 text-sm leading-6 text-[#A1A1AA]">
        Padrão: novos horários a cada 1 hora. Flexível: novos horários conforme a duração de cada serviço.
      </p>

      {profile.isLoading ? <p className="mt-3 text-sm text-[#A1A1AA]">Carregando preferência…</p> : null}
      {profile.isError ? <Alert>{describeError(profile.error)}</Alert> : null}
      {profile.data === null && !profile.isLoading && !profile.isError ? (
        <Alert tone="info">Seu perfil profissional ainda não foi cadastrado pelo proprietário.</Alert>
      ) : null}

      {profile.data ? (
        <div className="mt-4 space-y-3">
          {update.isError ? <Alert>{describeError(update.error)}</Alert> : null}
          <label htmlFor="own-slot-mode" className="block text-sm font-medium text-[#E4E4E7]">
            Frequência dos horários
          </label>
          <select
            id="own-slot-mode"
            className="min-h-12 w-full rounded-xl border border-white/10 bg-[#1C1C1C] px-4 text-sm outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20"
            value={profile.data.slot_mode}
            onChange={(e) => update.mutate(e.target.value as 'hourly' | 'flexible')}
            disabled={update.isPending}
          >
            <option value="hourly">Padrão — a cada 1 hora</option>
            <option value="flexible">Flexível — conforme duração do serviço</option>
          </select>
          {update.isPending ? <p className="text-sm text-[#A1A1AA]">Salvando preferência…</p> : null}
        </div>
      ) : null}
    </section>
  );
}

function describeAccess(access: SubscriptionAccess | null): { text: string; operational: boolean } {
  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');
  if (!access) return { text: 'Sem assinatura. O acesso operacional está bloqueado.', operational: false };
  if (access.status === 'trialing') {
    return access.operational
      ? { text: `Teste gratuito até ${fmt(access.trial_ends_at)}.`, operational: true }
      : { text: 'Teste gratuito encerrado. O painel operacional está bloqueado até a contratação.', operational: false };
  }
  if (access.status === 'active') {
    return access.operational
      ? { text: `Assinatura ativa até ${fmt(access.current_period_end)}.`, operational: true }
      : { text: 'Assinatura vencida sem pagamento confirmado. O painel operacional está bloqueado.', operational: false };
  }
  if (access.status === 'past_due') return { text: 'Pagamento vencido não confirmado. O painel operacional está bloqueado.', operational: false };
  if (access.status === 'blocked') return { text: 'Acesso operacional bloqueado. Seus dados estão preservados.', operational: false };
  return { text: 'Assinatura cancelada. Seus dados estão preservados.', operational: false };
}

export function HomePage() {
  const { loading, error, options, active, setActive } = useBarbershops();
  const [linkFeedback, setLinkFeedback] = useState('');

  const accessQuery = useQuery({
    queryKey: ['subscription-access', active?.barbershop.id],
    queryFn: () => getSubscriptionAccess(active!.barbershop.id),
    enabled: Boolean(active),
  });

  if (loading) return <FullPageMessage>Carregando…</FullPageMessage>;
  if (error) {
    return (
      <FullPageMessage>
        <Alert>Não foi possível carregar suas barbearias. Atualize a página.</Alert>
      </FullPageMessage>
    );
  }
  if (!active) return <Navigate to="/onboarding" replace />;

  const access = accessQuery.data ?? null;
  const accessDescription = describeAccess(access);
  const publicPath = `/b/${active.barbershop.slug}`;
  const publicUrl = `${window.location.origin}${publicPath}`;

  const copyPublicLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setLinkFeedback('Link copiado. Você já pode compartilhar com seus clientes.');
    } catch {
      setLinkFeedback('Não foi possível copiar automaticamente. Selecione e copie o endereço exibido acima.');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <section className="overflow-hidden rounded-xl border border-white/10 bg-[#141414] p-6 text-white shadow-panel sm:p-8">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-medium text-[#93C5FD]">PAINEL DE CONTROLE</p>
            <h1 className="mt-2 text-2xl font-bold sm:text-3xl">
              {active.barbershop.name}
            </h1>
            <p className="mt-2 text-sm text-slate-300">
              Gerencie sua barbearia em um só lugar.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <span className="rounded-full bg-[#141414]/10 px-4 py-2 text-xs font-medium text-white">
              {ROLE_LABEL[active.membership.role]}
            </span>
            <span className="rounded-full bg-[#141414]/10 px-4 py-2 text-xs font-medium text-white">
              {STATUS_LABEL[active.barbershop.status]}
            </span>
          </div>
        </div>
      </section>

      {options.length > 1 ? (
        <section className="rounded-2xl border border-white/10 bg-[#141414] p-5 shadow-sm">
          <label htmlFor="switch" className="mb-2 block text-sm font-semibold text-[#E4E4E7]">
            Barbearia selecionada
          </label>
          <select
            id="switch"
            value={active.barbershop.id}
            onChange={(e) => setActive(e.target.value)}
            className="min-h-12 w-full rounded-xl border border-white/10 bg-[#1C1C1C] px-4 text-sm outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20"
          >
            {options.map((o) => (
              <option key={o.barbershop.id} value={o.barbershop.id}>
                {o.barbershop.name} ({ROLE_LABEL[o.membership.role]})
              </option>
            ))}
          </select>
        </section>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-[#141414] p-5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#71717A]">Situação da barbearia</p>
          <p className="mt-2 text-xl font-bold text-white">
            {STATUS_LABEL[active.barbershop.status]}
          </p>
          <p className="mt-1 text-xs text-[#A1A1AA]">Status cadastral</p>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#141414] p-5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#71717A]">Assinatura</p>
          <p className="mt-2 text-sm font-semibold leading-6 text-white">
            {accessQuery.isLoading
              ? 'Carregando…'
              : accessQuery.isError
                ? 'Não foi possível carregar.'
                : accessDescription.text}
          </p>
          <p className={`mt-2 text-xs font-medium ${accessDescription.operational ? 'text-emerald-600' : 'text-amber-600'}`}>
            {accessDescription.operational ? 'Acesso operacional disponível' : 'Acesso operacional bloqueado'}
          </p>
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-bold text-white">Acesso rápido</h2>
          <p className="mt-1 text-sm text-[#A1A1AA]">Encontre as principais áreas do sistema.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Link to="/solicitacoes" className="group rounded-2xl border border-white/10 bg-[#141414] p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-[#2563EB] hover:shadow-md">
            <span className="text-2xl">▦</span>
            <h3 className="mt-3 font-semibold text-white group-hover:text-[#60A5FA]">Agenda e solicitações</h3>
            <p className="mt-1 text-sm text-[#A1A1AA]">Acompanhe os agendamentos da barbearia.</p>
          </Link>

          {active.membership.role === 'owner' ? (
            <>
              <Link to="/catalogo" className="group rounded-2xl border border-white/10 bg-[#141414] p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-[#2563EB] hover:shadow-md">
                <span className="text-2xl">✂</span>
                <h3 className="mt-3 font-semibold text-white group-hover:text-[#60A5FA]">Catálogo e expediente</h3>
                <p className="mt-1 text-sm text-[#A1A1AA]">Gerencie serviços e profissionais.</p>
              </Link>

              <Link to="/financeiro" className="group rounded-2xl border border-white/10 bg-[#141414] p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-[#2563EB] hover:shadow-md">
                <span className="text-2xl">◈</span>
                <h3 className="mt-3 font-semibold text-white group-hover:text-[#60A5FA]">Financeiro</h3>
                <p className="mt-1 text-sm text-[#A1A1AA]">Consulte pagamentos e despesas.</p>
              </Link>
            </>
          ) : null}

          <Link to="/onboarding" className="group rounded-2xl border border-dashed border-slate-300 bg-[#141414] p-5 transition hover:border-[#2563EB] hover:bg-[#2563EB]/10">
            <span className="text-2xl">＋</span>
            <h3 className="mt-3 font-semibold text-white group-hover:text-[#60A5FA]">Criar outra barbearia</h3>
            <p className="mt-1 text-sm text-[#A1A1AA]">Cadastre uma nova unidade no sistema.</p>
          </Link>
        </div>
      </section>

      {active.membership.role === 'barber' ? (
        <BarberSlotPreference membershipId={active.membership.id} />
      ) : null}

      <section className="rounded-2xl border border-[#414141] bg-[#242424] p-5 shadow-panel sm:p-6">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[#E5E5E5]">Página pública da barbearia</p>
            <p className="mt-1 text-sm text-[#A3A3A3]">Compartilhe este endereço para seus clientes conhecerem os serviços e solicitarem horários.</p>
            <p className="mt-3 break-all rounded-lg border border-[#454545] bg-[#2B2B2B] px-3 py-3 text-sm font-medium text-[#93C5FD]" aria-label="Link público da barbearia">
              {publicUrl}
            </p>
            {linkFeedback ? <p className="mt-2 text-xs text-[#B8B8B8]" role="status" aria-live="polite">{linkFeedback}</p> : null}
            <div className="mt-4 flex flex-col gap-2 sm:max-w-xs">
              <button type="button" onClick={() => void copyPublicLink()} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#2563EB] bg-[#2563EB] px-4 text-sm font-semibold text-white transition hover:bg-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#3B82F6] focus:ring-offset-2 focus:ring-offset-[#242424]">
                Copiar link
              </button>
              <a href={publicPath} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#505050] bg-[#303030] px-4 text-sm font-semibold text-[#D4D4D4] transition hover:bg-[#3A3A3A] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]">
                Abrir página pública
              </a>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-center rounded-xl border border-[#454545] bg-[#2B2B2B] p-4 sm:w-56">
            <p className="text-sm font-semibold text-[#E5E5E5]">QR Code para compartilhar</p>
            <img
              src={`https://api.qrserver.com/v1/create-qr-code/?size=320x320&format=png&data=${encodeURIComponent(publicUrl)}`}
              alt={`QR Code da página pública de ${active.barbershop.name}`}
              width={180}
              height={180}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="mt-3 h-44 w-44 rounded-lg bg-white object-contain p-1"
            />
            <a
              href={`https://api.qrserver.com/v1/create-qr-code/?size=640x640&format=png&data=${encodeURIComponent(publicUrl)}`}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-lg border border-[#505050] bg-[#343434] px-3 text-sm font-semibold text-[#D4D4D4] transition hover:bg-[#404040] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
            >
              Abrir QR Code para salvar PNG
            </a>
            <p className="mt-2 text-center text-xs leading-5 text-[#A3A3A3]">O QR Code direciona diretamente para a página pública desta barbearia.</p>
          </div>
        </div>
      </section>
    </div>
  );
}

