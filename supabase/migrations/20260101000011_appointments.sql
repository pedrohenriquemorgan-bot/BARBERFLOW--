-- Agendamentos, eventos e tokens de acesso do cliente.
-- Garantias no banco: sem sobreposição (EXCLUDE), snapshots, máquina de estados, histórico automático.
-- Pendente vencido: a EXCLUDE não conhece now(); por isso (A) job de expiração e (B) trigger que expira
-- pendentes vencidos sobrepostos antes de qualquer INSERT. A disponibilidade já ignora pendentes vencidos.

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  customer_id uuid not null,
  professional_id uuid not null,
  service_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending','confirmed','rejected','cancelled','expired','completed','no_show')),
  price_snapshot numeric(12,2) not null check (price_snapshot >= 0),
  duration_snapshot_minutes integer not null check (duration_snapshot_minutes > 0),
  service_name_snapshot text not null,
  professional_name_snapshot text not null,
  customer_name_snapshot text not null,
  customer_phone_snapshot text not null,
  expires_at timestamptz,
  rescheduled_from uuid,
  origin text not null check (origin in ('public','staff')),
  created_by uuid,
  rejection_reason text,
  cancellation_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint appointments_barbershop_id_key unique (barbershop_id, id),
  constraint appointments_customer_fk foreign key (barbershop_id, customer_id)
    references public.customers (barbershop_id, id) on delete restrict,
  constraint appointments_professional_fk foreign key (barbershop_id, professional_id)
    references public.professionals (barbershop_id, id) on delete restrict,
  constraint appointments_service_fk foreign key (barbershop_id, service_id)
    references public.services (barbershop_id, id) on delete restrict,
  constraint appointments_rescheduled_fk foreign key (barbershop_id, rescheduled_from)
    references public.appointments (barbershop_id, id) on delete restrict,
  constraint appointments_order check (ends_at > starts_at),
  constraint appointments_duration check (ends_at - starts_at = duration_snapshot_minutes * interval '1 minute'),
  constraint appointments_pending_expiry check ((status = 'pending') = (expires_at is not null)),
  constraint appointments_cancelled_at check ((status = 'cancelled') = (cancelled_at is not null)),
  constraint appointments_not_self check (rescheduled_from is null or rescheduled_from <> id),
  constraint appointments_no_overlap exclude using gist (
    professional_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (status in ('pending','confirmed'))
);
alter table public.appointments enable row level security;
revoke all on table public.appointments from anon, authenticated;
create index appointments_agenda_idx on public.appointments (barbershop_id, professional_id, starts_at);
create index appointments_status_idx on public.appointments (barbershop_id, status, starts_at);
create index appointments_pending_expiry_idx on public.appointments (expires_at) where status = 'pending';
create index appointments_customer_idx on public.appointments (customer_id);
create unique index appointments_one_pending_reschedule on public.appointments (rescheduled_from)
  where status = 'pending' and rescheduled_from is not null;
create trigger appointments_set_updated_at before update on public.appointments for each row execute function private.set_updated_at();

-- (B) expira pendentes vencidos que colidem com a nova reserva
create or replace function private.appointments_expire_overlapping()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('pending','confirmed') then
    update public.appointments a set status = 'expired', expires_at = null
     where a.professional_id = new.professional_id
       and a.status = 'pending' and a.expires_at <= now()
       and tstzrange(a.starts_at, a.ends_at) && tstzrange(new.starts_at, new.ends_at);
  end if;
  return new;
end;
$$;
revoke all on function private.appointments_expire_overlapping() from public, anon, authenticated;
create trigger appointments_expire_overlapping before insert on public.appointments
  for each row execute function private.appointments_expire_overlapping();

-- Máquina de estados e imutabilidade. completed/no_show são terminais (correção: decisão PE-07 pendente).
create or replace function private.appointments_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.barbershop_id is distinct from old.barbershop_id or new.customer_id is distinct from old.customer_id
     or new.professional_id is distinct from old.professional_id or new.service_id is distinct from old.service_id
     or new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at
     or new.price_snapshot is distinct from old.price_snapshot
     or new.duration_snapshot_minutes is distinct from old.duration_snapshot_minutes
     or new.service_name_snapshot is distinct from old.service_name_snapshot
     or new.professional_name_snapshot is distinct from old.professional_name_snapshot
     or new.customer_name_snapshot is distinct from old.customer_name_snapshot
     or new.customer_phone_snapshot is distinct from old.customer_phone_snapshot
     or new.rescheduled_from is distinct from old.rescheduled_from or new.origin is distinct from old.origin then
    raise exception 'appointment identity and snapshots are immutable';
  end if;
  if new.status <> old.status then
    if (old.status, new.status) not in (
      ('pending','confirmed'), ('pending','rejected'), ('pending','cancelled'), ('pending','expired'),
      ('confirmed','cancelled'), ('confirmed','completed'), ('confirmed','no_show')) then
      raise exception 'invalid appointment transition % -> %', old.status, new.status using errcode = 'BF409';
    end if;
    if new.status in ('completed','no_show') and new.starts_at > now() then
      raise exception 'final status only after the appointment start' using errcode = 'BF409';
    end if;
    if new.status <> 'pending' then new.expires_at := null; end if;
    if new.status = 'cancelled' then
      new.cancelled_at := coalesce(new.cancelled_at, now());
      new.cancelled_by := coalesce(new.cancelled_by, (select auth.uid()));
    end if;
  end if;
  return new;
end;
$$;
create trigger appointments_guard before update on public.appointments for each row execute function private.appointments_guard();

-- ---------- eventos (histórico append-only, gerado por trigger) ----------
create or replace function private.append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% is append-only', tg_table_name;
end;
$$;

create table public.appointment_events (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  appointment_id uuid not null,
  actor_user_id uuid,
  actor_type text not null check (actor_type in ('user','public','system','platform_admin')),
  event_type text not null,
  from_status text,
  to_status text,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint ae_appointment_fk foreign key (barbershop_id, appointment_id)
    references public.appointments (barbershop_id, id) on delete restrict
);
alter table public.appointment_events enable row level security;
revoke all on table public.appointment_events from anon, authenticated;
create index ae_appointment_idx on public.appointment_events (appointment_id, created_at);
create trigger ae_no_update_delete before update or delete on public.appointment_events for each row execute function private.append_only();
create trigger ae_no_truncate before truncate on public.appointment_events for each statement execute function private.append_only();

create or replace function private.appointments_log_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_type text;
  v_actor text := coalesce(nullif(current_setting('barberflow.actor_type', true), ''), case when v_uid is null then 'system' else 'user' end);
begin
  if tg_op = 'INSERT' then
    insert into public.appointment_events (barbershop_id, appointment_id, actor_user_id, actor_type, event_type, to_status, metadata)
    values (new.barbershop_id, new.id, v_uid, v_actor, 'created', new.status,
            jsonb_build_object('origin', new.origin, 'rescheduled_from', new.rescheduled_from));
  elsif new.status is distinct from old.status then
    v_type := case new.status when 'confirmed' then 'approved' when 'rejected' then 'rejected'
              when 'cancelled' then 'cancelled' when 'expired' then 'expired'
              when 'completed' then 'completed' when 'no_show' then 'no_show' else 'status_changed' end;
    insert into public.appointment_events (barbershop_id, appointment_id, actor_user_id, actor_type, event_type, from_status, to_status, reason)
    values (new.barbershop_id, new.id, v_uid, v_actor, v_type, old.status, new.status,
            coalesce(new.cancellation_reason, new.rejection_reason));
  end if;
  return null;
end;
$$;
revoke all on function private.appointments_log_event() from public, anon, authenticated;
create trigger appointments_log_event after insert or update of status on public.appointments
  for each row execute function private.appointments_log_event();
create trigger appointments_audit after insert or update or delete on public.appointments
  for each row execute function private.audit_row_change();

-- ---------- tokens de acesso do cliente (sem GRANT: só funções) ----------
-- PE-26 provisório: um token por reserva, finalidade 'manage' (consultar, cancelar confirmada, pedir reagendamento),
-- válido até 24 h após o fim do atendimento. Só o hash é armazenado.
create table public.appointment_access_tokens (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  appointment_id uuid not null,
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  purpose text not null check (purpose in ('manage')),
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  constraint aat_appointment_fk foreign key (barbershop_id, appointment_id)
    references public.appointments (barbershop_id, id) on delete restrict,
  constraint aat_hash_key unique (token_hash)
);
alter table public.appointment_access_tokens enable row level security;
revoke all on table public.appointment_access_tokens from anon, authenticated;
create index aat_appointment_idx on public.appointment_access_tokens (appointment_id);

-- ---------- RLS: leitura por proprietário e barbeiro responsável; escrita só por funções ----------
grant select on public.appointments to authenticated;
create policy appointments_select on public.appointments for select to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') or private.is_own_professional(barbershop_id, professional_id));
grant select on public.appointment_events to authenticated;
create policy ae_select on public.appointment_events for select to authenticated
  using (exists (select 1 from public.appointments a
                 where a.barbershop_id = appointment_events.barbershop_id and a.id = appointment_events.appointment_id
                   and (private.has_barbershop_role(a.barbershop_id, 'owner')
                        or private.is_own_professional(a.barbershop_id, a.professional_id))));
