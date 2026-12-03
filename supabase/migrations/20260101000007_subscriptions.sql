-- Assinaturas: plans, subscriptions, subscription_payments, webhook_events.
-- Regras aprovadas: plano único no lançamento; trial de 7 dias uma vez por barbearia; sem carência;
-- bloqueio imediato ao fim do trial ou com assinatura vencida; estados trialing/active/past_due/blocked/cancelled.
-- Valores comerciais (nome, preço, limite) NÃO são inventados: plans nasce vazia, preenchida pelo super_admin.

-- ---------- plans ----------
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  description text check (description is null or char_length(description) <= 1000),
  price numeric(12,2) not null check (price >= 0),
  billing_interval text not null default 'month' check (billing_interval = 'month'),
  max_professionals integer check (max_professionals is null or max_professionals > 0), -- NULL = ilimitado
  features jsonb not null default '{}'::jsonb check (jsonb_typeof(features) = 'object'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint plans_name_key unique (name)
);
alter table public.plans enable row level security;
revoke all on table public.plans from anon, authenticated;
create trigger plans_set_updated_at before update on public.plans
  for each row execute function private.set_updated_at();

-- ---------- subscriptions ----------
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete restrict,
  plan_id uuid references public.plans (id) on delete restrict,   -- nulo durante o trial
  status text not null check (status in ('trialing','active','past_due','blocked','cancelled')),
  trial_started_at timestamptz,
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  contracted_price numeric(12,2) check (contracted_price is null or contracted_price >= 0), -- preço preservado
  cancel_at_period_end boolean not null default false,
  cancellation_requested_at timestamptz,
  cancelled_at timestamptz,
  provider text,
  provider_subscription_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscriptions_barbershop_id_key unique (barbershop_id, id),
  constraint subscriptions_trial_pair check ((trial_started_at is null) = (trial_ends_at is null)),
  constraint subscriptions_trial_7_days check (trial_started_at is null or trial_ends_at - trial_started_at = interval '7 days'),
  constraint subscriptions_trialing_has_trial check (status <> 'trialing' or trial_started_at is not null),
  constraint subscriptions_period_pair check ((current_period_start is null) = (current_period_end is null)),
  constraint subscriptions_period_order check (current_period_end is null or current_period_end > current_period_start),
  constraint subscriptions_paid_states check (
    status not in ('active','past_due')
    or (plan_id is not null and current_period_end is not null and contracted_price is not null)),
  constraint subscriptions_cancelled_at check ((status = 'cancelled') = (cancelled_at is not null))
);
alter table public.subscriptions enable row level security;
revoke all on table public.subscriptions from anon, authenticated;
create trigger subscriptions_set_updated_at before update on public.subscriptions
  for each row execute function private.set_updated_at();

-- Uma assinatura viva por barbearia (histórico cancelado permanece).
create unique index subscriptions_one_live_per_barbershop on public.subscriptions (barbershop_id) where status <> 'cancelled';
-- Teste gratuito: no máximo uma linha com trial por barbearia, para sempre (linhas nunca são apagadas; trial é imutável).
create unique index subscriptions_trial_once_per_barbershop on public.subscriptions (barbershop_id) where trial_started_at is not null;
create unique index subscriptions_provider_id_key on public.subscriptions (provider, provider_subscription_id) where provider_subscription_id is not null;
create index subscriptions_trial_expiry_idx on public.subscriptions (trial_ends_at) where status = 'trialing';

create or replace function private.subscriptions_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.barbershop_id is distinct from old.barbershop_id then
    raise exception 'barbershop_id is immutable on subscriptions';
  end if;
  if old.trial_started_at is not null
     and (new.trial_started_at is distinct from old.trial_started_at
          or new.trial_ends_at is distinct from old.trial_ends_at) then
    raise exception 'trial dates are immutable';
  end if;
  if new.status <> old.status
     and (old.status, new.status) not in (
       ('trialing','active'), ('trialing','blocked'), ('trialing','cancelled'),
       ('active','past_due'), ('active','cancelled'),
       ('past_due','active'), ('past_due','blocked'), ('past_due','cancelled'),
       ('blocked','active'), ('blocked','cancelled')) then
    raise exception 'invalid subscription transition % -> %', old.status, new.status;
  end if;
  return new;
end;
$$;
create trigger subscriptions_guard before update on public.subscriptions
  for each row execute function private.subscriptions_guard();

-- ---------- subscription_payments ----------
-- Estados provisórios (proposta da Fase 012): pending, confirmed, refused, refunded.
create table public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null,
  barbershop_id uuid not null,
  provider text not null,
  provider_payment_id text,
  amount numeric(12,2) not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending','confirmed','refused','refunded')),
  due_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscription_payments_subscription_fk foreign key (barbershop_id, subscription_id)
    references public.subscriptions (barbershop_id, id) on delete restrict,
  constraint subscription_payments_paid_at check ((status in ('confirmed','refunded')) = (paid_at is not null))
);
alter table public.subscription_payments enable row level security;
revoke all on table public.subscription_payments from anon, authenticated;
create unique index subscription_payments_provider_key on public.subscription_payments (provider, provider_payment_id) where provider_payment_id is not null;
create index subscription_payments_subscription_idx on public.subscription_payments (barbershop_id, subscription_id, created_at desc);
create trigger subscription_payments_set_updated_at before update on public.subscription_payments
  for each row execute function private.set_updated_at();

-- ---------- webhook_events (somente backend) ----------
create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  external_event_id text not null,
  event_type text not null,
  occurred_at timestamptz,
  payload jsonb not null,   -- minimizar: gravar só o necessário (retenção pendente)
  status text not null default 'received' check (status in ('received','processed','failed','ignored')),
  processing_attempts integer not null default 0 check (processing_attempts >= 0),
  last_error text,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint webhook_events_provider_event_key unique (provider, external_event_id)
);
alter table public.webhook_events enable row level security;
revoke all on table public.webhook_events from anon, authenticated;
create index webhook_events_unprocessed_idx on public.webhook_events (created_at) where status in ('received','failed');

-- ---------- auditoria ----------
create trigger plans_audit after insert or update or delete on public.plans
  for each row execute function private.audit_row_change();
create trigger subscriptions_audit after insert or update or delete on public.subscriptions
  for each row execute function private.audit_row_change();
create trigger subscription_payments_audit after insert or update or delete on public.subscription_payments
  for each row execute function private.audit_row_change();

-- ---------- acesso operacional (fonte única da regra de bloqueio) ----------
-- Operacional = barbearia ativa E (trial vigente OU assinatura active com período vigente).
-- Calculado pelo relógio do servidor: não depende de job rodar.
create or replace function private.is_subscription_operational(p_barbershop_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.subscriptions s
    join public.barbershops b on b.id = s.barbershop_id
    where s.barbershop_id = p_barbershop_id
      and b.status = 'active'
      and ((s.status = 'trialing' and s.trial_ends_at > now())
           or (s.status = 'active' and s.current_period_end > now()))
  );
$$;

create or replace function private.assert_operational(p_barbershop_id uuid)
returns void
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not private.is_subscription_operational(p_barbershop_id) then
    raise exception 'subscription_not_operational' using errcode = 'BF402';
  end if;
end;
$$;

revoke all on function private.is_subscription_operational(uuid) from public, anon;
revoke all on function private.assert_operational(uuid) from public, anon;
grant execute on function private.is_subscription_operational(uuid) to authenticated;
grant execute on function private.assert_operational(uuid) to authenticated;

-- ---------- trial ----------
create or replace function private.start_barbershop_trial(p_barbershop_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_now timestamptz := now();
begin
  insert into public.subscriptions (barbershop_id, status, trial_started_at, trial_ends_at)
  values (p_barbershop_id, 'trialing', v_now, v_now + interval '168 hours')
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function private.start_barbershop_trial(uuid) from public, anon, authenticated;

-- Job: marca trials vencidos como blocked (lotes, SKIP LOCKED, idempotente). Chamar com service_role / pg_cron.
create or replace function private.expire_barbershop_trials(p_batch integer default 500)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  with due as (
    select id from public.subscriptions
    where status = 'trialing' and trial_ends_at <= now()
    order by trial_ends_at
    limit p_batch
    for update skip locked
  ), upd as (
    update public.subscriptions s set status = 'blocked'
    from due where s.id = due.id
    returning 1
  )
  select count(*) into v_count from upd;
  return v_count;
end;
$$;
revoke all on function private.expire_barbershop_trials(integer) from public, anon, authenticated;
grant execute on function private.expire_barbershop_trials(integer) to service_role;

-- ---------- limite de profissionais (criação e REATIVAÇÃO), seguro sob concorrência ----------
-- Trava a linha da assinatura; conta profissionais ativos; max_professionals NULL = ilimitado.
-- Durante o trial (sem plano) não há limite: decisão provisória, depende do plano único.
create or replace function private.professionals_capacity_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan uuid;
  v_max integer;
  v_count integer;
begin
  if not new.active then return new; end if;
  if tg_op = 'UPDATE' then
    if old.active then return new; end if;
  end if;

  select s.plan_id into v_plan
  from public.subscriptions s
  where s.barbershop_id = new.barbershop_id and s.status <> 'cancelled'
  for update;
  if not found or not private.is_subscription_operational(new.barbershop_id) then
    raise exception 'subscription_not_operational' using errcode = 'BF402';
  end if;

  if v_plan is not null then
    select p.max_professionals into v_max from public.plans p where p.id = v_plan;
    if v_max is not null then
      select count(*) into v_count from public.professionals pr
      where pr.barbershop_id = new.barbershop_id and pr.active and pr.id <> new.id;
      if v_count >= v_max then
        raise exception 'professional_limit_reached' using errcode = 'BF403';
      end if;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.professionals_capacity_guard() from public, anon, authenticated;
create trigger professionals_capacity_guard before insert or update of active on public.professionals
  for each row execute function private.professionals_capacity_guard();

-- ---------- RLS ----------
grant select on public.plans to authenticated;
create policy plans_select on public.plans for select to authenticated
  using (active or private.is_platform_admin('super_admin'));

grant select on public.subscriptions to authenticated;
create policy subscriptions_select on public.subscriptions for select to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') or private.is_platform_admin('super_admin'));

grant select on public.subscription_payments to authenticated;
create policy subscription_payments_select on public.subscription_payments for select to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') or private.is_platform_admin('super_admin'));
-- webhook_events: RLS ativa, sem policy e sem GRANT = inacessível pela API.

-- ---------- RPC: estado de acesso (qualquer membro ativo, inclusive barbeiro) ----------
create or replace function public.my_subscription_access(p_barbershop_id uuid)
returns table (status text, operational boolean, trial_ends_at timestamptz, current_period_end timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select s.status, private.is_subscription_operational(s.barbershop_id), s.trial_ends_at, s.current_period_end
  from public.subscriptions s
  where s.barbershop_id = p_barbershop_id
    and s.status <> 'cancelled'
    and private.is_active_member(p_barbershop_id)
  limit 1;
$$;
revoke all on function public.my_subscription_access(uuid) from public, anon;
grant execute on function public.my_subscription_access(uuid) to authenticated;
