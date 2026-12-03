-- Fila de notificações (disparada por appointment_events), rate limit e leitura pública da vitrine.
-- Falha de notificação NUNCA impede o agendamento (enfileiramento protegido por EXCEPTION).
-- Provisórios: retries 1/5/15/60 min, máximo 5 tentativas (confirmar); e-mail só para eventos transacionais ao cliente;
-- aviso à equipe vai ao telefone do perfil do profissional responsável (WhatsApp) quando houver.
-- Consentimento do cliente é rechecado NO ENVIO (claim). Provedor de WhatsApp/e-mail: PENDENTE (não há worker de envio ainda).

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete restrict,
  appointment_id uuid,
  audience text not null check (audience in ('customer','staff')),
  customer_id uuid,
  recipient text not null,
  channel text not null check (channel in ('whatsapp','email')),
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','sending','sent','dead','cancelled')),
  dedupe_key text not null,
  provider text,
  provider_message_id text,
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  scheduled_for timestamptz not null default now(),
  claimed_at timestamptz,
  lease_expires_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notifications_dedupe_key unique (dedupe_key),
  constraint notifications_appointment_fk foreign key (barbershop_id, appointment_id)
    references public.appointments (barbershop_id, id) on delete restrict
);
alter table public.notifications enable row level security;
revoke all on table public.notifications from anon, authenticated;
create index notifications_due_idx on public.notifications (scheduled_for) where status = 'pending';
create index notifications_lease_idx on public.notifications (lease_expires_at) where status = 'sending';
create index notifications_appointment_idx on public.notifications (appointment_id);
create trigger notifications_set_updated_at before update on public.notifications for each row execute function private.set_updated_at();

create or replace function private.enqueue_notification(
  p_barbershop uuid, p_appointment uuid, p_audience text, p_customer uuid, p_recipient text,
  p_channel text, p_event text, p_payload jsonb, p_scheduled timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_recipient is null or btrim(p_recipient) = '' then return; end if;
  insert into public.notifications (barbershop_id, appointment_id, audience, customer_id, recipient, channel, event_type, payload, scheduled_for, dedupe_key)
  values (p_barbershop, p_appointment, p_audience, p_customer, p_recipient, p_channel, p_event, p_payload, p_scheduled,
          p_appointment::text || ':' || p_event || ':' || p_channel || ':' || p_audience || ':' || p_recipient)
  on conflict (dedupe_key) do nothing;
end;
$$;
revoke all on function private.enqueue_notification(uuid, uuid, text, uuid, text, text, text, jsonb, timestamptz) from public, anon, authenticated;

create or replace function private.enqueue_from_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_a public.appointments%rowtype; v_det public.customer_details%rowtype; v_staff_phone text;
  v_payload jsonb; v_event text; v_remind timestamptz;
begin
  begin
    select * into v_a from public.appointments where id = new.appointment_id;
    select * into v_det from public.customer_details where customer_id = v_a.customer_id;
    select pr.phone into v_staff_phone
      from public.professionals p
      join public.memberships m on m.barbershop_id = p.barbershop_id and m.id = p.membership_id
      join public.profiles pr on pr.id = m.user_id
     where p.id = v_a.professional_id;
    v_payload := jsonb_build_object('starts_at', v_a.starts_at, 'service', v_a.service_name_snapshot,
                                    'professional', v_a.professional_name_snapshot, 'customer_name', v_a.customer_name_snapshot);

    v_event := case when new.event_type = 'created' and v_a.rescheduled_from is null then 'request_received'
                    when new.event_type = 'created' then 'reschedule_requested'
                    when new.event_type in ('approved','rejected','cancelled') then new.event_type end;
    if v_event is not null and v_a.origin = 'public' or (v_event is not null and new.event_type <> 'created') then
      if v_det.whatsapp_consent then
        perform private.enqueue_notification(v_a.barbershop_id, v_a.id, 'customer', v_a.customer_id, v_a.customer_phone_snapshot, 'whatsapp', v_event, v_payload);
      elsif v_det.email is not null then
        perform private.enqueue_notification(v_a.barbershop_id, v_a.id, 'customer', v_a.customer_id, v_det.email, 'email', v_event, v_payload);
      end if;
    end if;
    if new.event_type = 'created' and v_a.origin = 'public' then
      perform private.enqueue_notification(v_a.barbershop_id, v_a.id, 'staff', null, v_staff_phone, 'whatsapp',
        case when v_a.rescheduled_from is null then 'staff_new_request' else 'staff_reschedule_request' end, v_payload);
    end if;
    if new.event_type = 'cancelled' and new.actor_type = 'public' then
      perform private.enqueue_notification(v_a.barbershop_id, v_a.id, 'staff', null, v_staff_phone, 'whatsapp', 'staff_cancelled_by_customer', v_payload);
    end if;
    if new.event_type = 'approved' and v_det.whatsapp_consent then
      foreach v_remind in array array[v_a.starts_at - interval '24 hours', v_a.starts_at - interval '2 hours'] loop
        if v_remind > now() then
          perform private.enqueue_notification(v_a.barbershop_id, v_a.id, 'customer', v_a.customer_id, v_a.customer_phone_snapshot, 'whatsapp',
            case when v_remind = v_a.starts_at - interval '24 hours' then 'reminder_24h' else 'reminder_2h' end, v_payload, v_remind);
        end if;
      end loop;
    end if;
    if new.event_type in ('cancelled','rejected','expired','completed','no_show') then
      update public.notifications set status = 'cancelled', last_error = 'appointment_' || new.event_type
       where appointment_id = v_a.id and status = 'pending' and event_type like 'reminder\_%';
    end if;
  exception when others then
    raise warning 'enqueue_from_event failed for appointment %: %', new.appointment_id, sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function private.enqueue_from_event() from public, anon, authenticated;
create trigger appointment_events_enqueue after insert on public.appointment_events
  for each row execute function private.enqueue_from_event();

-- Worker (service_role): reserva com lease, recupera tarefas presas, rechecagem de consentimento.
create or replace function private.claim_notification_jobs(p_limit integer default 20, p_lease_seconds integer default 120)
returns setof public.notifications language plpgsql security definer set search_path = '' as $$
begin
  update public.notifications set status = 'dead', last_error = coalesce(last_error, 'max_attempts_reached')
   where status = 'sending' and lease_expires_at <= now() and attempts >= 5;
  update public.notifications n set status = 'cancelled', last_error = 'consent_revoked'
   where n.status = 'pending' and n.audience = 'customer' and n.channel = 'whatsapp'
     and not exists (select 1 from public.customer_details d where d.customer_id = n.customer_id and d.whatsapp_consent);
  return query
    with due as (
      select id from public.notifications
       where (status = 'pending' and scheduled_for <= now())
          or (status = 'sending' and lease_expires_at <= now() and attempts < 5)
       order by scheduled_for limit p_limit for update skip locked
    )
    update public.notifications n set status = 'sending', claimed_at = now(),
           lease_expires_at = now() + make_interval(secs => p_lease_seconds), attempts = n.attempts + 1
      from due where n.id = due.id returning n.*;
end;
$$;

create or replace function private.complete_notification_job(
  p_id uuid, p_success boolean, p_provider text default null, p_provider_message_id text default null, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.notifications%rowtype;
begin
  select * into v from public.notifications where id = p_id and status = 'sending' for update;
  if not found then raise exception 'invalid_job' using errcode = 'BF404'; end if;
  if p_success then
    update public.notifications set status = 'sent', sent_at = now(), provider = p_provider,
           provider_message_id = p_provider_message_id, lease_expires_at = null where id = p_id;
  elsif v.attempts >= 5 then
    update public.notifications set status = 'dead', last_error = left(p_error, 500), lease_expires_at = null where id = p_id;
  else
    update public.notifications set status = 'pending', last_error = left(p_error, 500), lease_expires_at = null,
           scheduled_for = now() + make_interval(mins => (array[1, 5, 15, 60])[least(v.attempts, 4)]) where id = p_id;
  end if;
end;
$$;
revoke all on function private.claim_notification_jobs(integer, integer) from public, anon, authenticated;
revoke all on function private.complete_notification_job(uuid, boolean, text, text, text) from public, anon, authenticated;
grant execute on function private.claim_notification_jobs(integer, integer) to service_role;
grant execute on function private.complete_notification_job(uuid, boolean, text, text, text) to service_role;

create or replace function public.claim_notification_jobs(p_limit integer default 20, p_lease_seconds integer default 120)
returns setof public.notifications language sql security definer set search_path = '' as $$
  select * from private.claim_notification_jobs(p_limit, p_lease_seconds);
$$;
create or replace function public.complete_notification_job(
  p_id uuid, p_success boolean, p_provider text default null, p_provider_message_id text default null, p_error text default null)
returns void language sql security definer set search_path = '' as $$
  select private.complete_notification_job(p_id, p_success, p_provider, p_provider_message_id, p_error);
$$;
revoke all on function public.claim_notification_jobs(integer, integer) from public, anon, authenticated;
revoke all on function public.complete_notification_job(uuid, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_notification_jobs(integer, integer) to service_role;
grant execute on function public.complete_notification_job(uuid, boolean, text, text, text) to service_role;

-- ---------- rate limit (usado pela Edge Function) ----------
create table public.rate_limit_hits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);
alter table public.rate_limit_hits enable row level security;
revoke all on table public.rate_limit_hits from anon, authenticated;

create or replace function public.hit_rate_limit(p_key text, p_window_seconds integer, p_max integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds); v_hits integer;
begin
  insert into public.rate_limit_hits (key, window_start, hits) values (left(p_key, 200), v_start, 1)
  on conflict (key, window_start) do update set hits = public.rate_limit_hits.hits + 1
  returning hits into v_hits;
  if random() < 0.01 then delete from public.rate_limit_hits where window_start < now() - interval '1 day'; end if;
  return v_hits <= p_max;
end;
$$;
revoke all on function public.hit_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, integer, integer) to service_role;

-- ---------- vitrine pública (só service_role, via Edge Function) ----------
create or replace function public.get_public_barbershop(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_b public.barbershops%rowtype;
begin
  select * into v_b from public.barbershops where slug = lower(btrim(p_slug)) and status = 'active';
  if not found or not private.is_subscription_operational(v_b.id) then return null; end if;
  return jsonb_build_object(
    'barbershop', jsonb_build_object('id', v_b.id, 'name', v_b.name, 'slug', v_b.slug, 'description', v_b.description,
                  'phone', v_b.phone, 'address', v_b.address, 'logo_url', v_b.logo_url, 'cover_url', v_b.cover_url, 'timezone', v_b.timezone),
    'professionals', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'display_name', p.display_name, 'bio', p.bio, 'avatar_url', p.avatar_url,
        'services', (select coalesce(jsonb_agg(jsonb_build_object('service_id', ps.service_id, 'name', sv.name, 'description', sv.description,
                       'price', ps.price, 'duration_minutes', ps.duration_minutes) order by sv.name), '[]'::jsonb)
                     from public.professional_services ps join public.services sv on sv.barbershop_id = ps.barbershop_id and sv.id = ps.service_id
                     where ps.barbershop_id = p.barbershop_id and ps.professional_id = p.id and ps.active and sv.active)) order by p.display_name)
      from public.professionals p join public.memberships m on m.barbershop_id = p.barbershop_id and m.id = p.membership_id
      where p.barbershop_id = v_b.id and p.active and m.status = 'active'), '[]'::jsonb));
end;
$$;
revoke all on function public.get_public_barbershop(text) from public, anon, authenticated;
grant execute on function public.get_public_barbershop(text) to service_role;
