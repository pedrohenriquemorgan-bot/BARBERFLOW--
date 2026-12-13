-- Agendamento público com vários serviços em uma única reserva.
-- Mantém appointments como registro principal para compatibilidade com agenda, estados e financeiro.
create table public.appointment_services (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  appointment_id uuid not null,
  service_id uuid not null,
  position smallint not null check (position between 1 and 10),
  service_name_snapshot text not null,
  price_snapshot numeric(12,2) not null check (price_snapshot >= 0),
  duration_snapshot_minutes integer not null check (duration_snapshot_minutes between 5 and 720),
  created_at timestamptz not null default now(),
  constraint appointment_services_appointment_fk
    foreign key (barbershop_id, appointment_id)
    references public.appointments (barbershop_id, id) on delete restrict,
  constraint appointment_services_service_fk
    foreign key (barbershop_id, service_id)
    references public.services (barbershop_id, id) on delete restrict,
  constraint appointment_services_unique_service unique (appointment_id, service_id),
  constraint appointment_services_unique_position unique (appointment_id, position)
);
alter table public.appointment_services enable row level security;
revoke all on public.appointment_services from anon, authenticated;
grant select on public.appointment_services to authenticated;
grant all on public.appointment_services to service_role;
create index appointment_services_appointment_idx
  on public.appointment_services (barbershop_id, appointment_id, position);
create policy appointment_services_select on public.appointment_services
  for select to authenticated using (
    exists (
      select 1 from public.appointments a
      where a.barbershop_id = appointment_services.barbershop_id
        and a.id = appointment_services.appointment_id
        and (private.has_barbershop_role(a.barbershop_id, 'owner')
             or private.is_own_professional(a.barbershop_id, a.professional_id))
    )
  );
create trigger appointment_services_audit
  after insert or update or delete on public.appointment_services
  for each row execute function private.audit_row_change();

-- Backfill: reservas antigas continuam aparecendo como um único serviço.
insert into public.appointment_services
  (barbershop_id, appointment_id, service_id, position, service_name_snapshot, price_snapshot, duration_snapshot_minutes)
select a.barbershop_id, a.id, a.service_id, 1, a.service_name_snapshot, a.price_snapshot, a.duration_snapshot_minutes
from public.appointments a
where not exists (
  select 1 from public.appointment_services aps where aps.appointment_id = a.id
);

create or replace function private.compute_slots_multi_services(
  p_barbershop_id uuid, p_professional_id uuid, p_service_ids uuid[], p_date date)
returns table (slot_starts_at timestamptz, slot_ends_at timestamptz, slot_price numeric, slot_duration_minutes integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text; v_step integer; v_min integer; v_max integer;
  v_price numeric; v_dur integer; v_count integer;
begin
  if not private.is_subscription_operational(p_barbershop_id) then return; end if;
  if p_service_ids is null or cardinality(p_service_ids) < 1 or cardinality(p_service_ids) > 10
     or (select count(distinct requested.service_id) from unnest(p_service_ids) as requested(service_id)) <> cardinality(p_service_ids) then
    return;
  end if;
  select b.timezone, s.slot_interval_minutes, s.minimum_advance_minutes, s.maximum_advance_days
    into v_tz, v_step, v_min, v_max
    from public.barbershops b
    join public.barbershop_settings s on s.barbershop_id = b.id
   where b.id = p_barbershop_id;
  if v_tz is null or v_step is null then return; end if;

  select count(*), coalesce(sum(ps.price), 0), coalesce(sum(ps.duration_minutes), 0)
    into v_count, v_price, v_dur
    from unnest(p_service_ids) requested(service_id)
    join public.professional_services ps
      on ps.barbershop_id = p_barbershop_id
     and ps.professional_id = p_professional_id
     and ps.service_id = requested.service_id
     and ps.active
    join public.professionals p
      on p.barbershop_id = ps.barbershop_id and p.id = ps.professional_id and p.active
    join public.memberships m
      on m.barbershop_id = p.barbershop_id and m.id = p.membership_id and m.status = 'active'
    join public.services sv
      on sv.barbershop_id = ps.barbershop_id and sv.id = ps.service_id and sv.active;
  if v_count <> cardinality(p_service_ids) or v_dur <= 0 then return; end if;

  return query
    select slot.s, slot.s + make_interval(mins => v_dur), v_price, v_dur
      from public.working_hours wh
     cross join lateral generate_series(0, 1440 / v_step) g
     cross join lateral (
       select (((p_date + wh.start_time) + make_interval(mins => g * v_step)) at time zone v_tz) as s,
              ((p_date + wh.start_time) + make_interval(mins => g * v_step + v_dur)) as le
     ) slot
     where wh.barbershop_id = p_barbershop_id and wh.professional_id = p_professional_id and wh.active
       and wh.weekday = extract(dow from p_date)::int
       and slot.le <= p_date + wh.end_time
       and slot.s >= now() + make_interval(mins => v_min)
       and slot.s <= now() + make_interval(days => v_max)
       and private.interval_is_free(p_barbershop_id, p_professional_id, slot.s, slot.s + make_interval(mins => v_dur))
     order by slot.s;
end;
$$;
revoke all on function private.compute_slots_multi_services(uuid, uuid, uuid[], date) from public, anon, authenticated;

create or replace function public.get_public_available_slots_multi_services(
  p_barbershop_id uuid, p_professional_id uuid, p_service_ids uuid[], p_date date)
returns table (slot_starts_at timestamptz, slot_ends_at timestamptz, slot_price numeric, slot_duration_minutes integer)
language sql stable security definer set search_path = '' as $$
  select * from private.compute_slots_multi_services(p_barbershop_id, p_professional_id, p_service_ids, p_date);
$$;
revoke all on function public.get_public_available_slots_multi_services(uuid, uuid, uuid[], date) from public, anon, authenticated;
grant execute on function public.get_public_available_slots_multi_services(uuid, uuid, uuid[], date) to service_role;

create or replace function public.create_public_appointment_multi_services(
  p_barbershop_id uuid, p_professional_id uuid, p_service_ids uuid[], p_starts_at timestamptz,
  p_name text, p_phone text, p_whatsapp_consent boolean default false, p_consent_source text default null)
returns table (appointment_id uuid, access_token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  c_max_pending constant int := 3;
  v_tz text; v_exp_min int; v_slot record; v_customer uuid; v_pending int;
  v_pro_name text; v_svc_name text; v_id uuid; v_exp timestamptz; v_tok record; v_cname text;
  v_primary_service uuid; v_count integer;
begin
  perform private.assert_operational(p_barbershop_id);
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' or char_length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_service_ids is null or cardinality(p_service_ids) < 1 or cardinality(p_service_ids) > 10
     or (select count(distinct requested.service_id) from unnest(p_service_ids) as requested(service_id)) <> cardinality(p_service_ids) then
    raise exception 'invalid_services' using errcode = '22023';
  end if;
  if p_whatsapp_consent and coalesce(btrim(p_consent_source), '') = '' then
    raise exception 'consent_source_required' using errcode = '22023';
  end if;

  select p.display_name into v_pro_name
    from public.professionals p
   where p.id = p_professional_id and p.barbershop_id = p_barbershop_id and p.active
   for update;
  if not found then raise exception 'slot_unavailable' using errcode = 'BF410'; end if;

  select b.timezone, s.pending_expiration_minutes into v_tz, v_exp_min
    from public.barbershops b join public.barbershop_settings s on s.barbershop_id = b.id
   where b.id = p_barbershop_id;
  select * into v_slot
    from private.compute_slots_multi_services(p_barbershop_id, p_professional_id, p_service_ids, (p_starts_at at time zone v_tz)::date) cs
   where cs.slot_starts_at = p_starts_at;
  if not found then raise exception 'slot_unavailable' using errcode = 'BF410'; end if;

  select string_agg(sv.name, ' + ' order by requested.ordinality)
    into v_svc_name
    from unnest(p_service_ids) with ordinality requested(service_id, ordinality)
    join public.services sv on sv.id = requested.service_id and sv.barbershop_id = p_barbershop_id;
  v_primary_service := p_service_ids[1];

  insert into public.customers (barbershop_id, name, phone)
  values (p_barbershop_id, btrim(p_name), p_phone)
  on conflict (barbershop_id, phone) do nothing returning id into v_customer;
  if v_customer is null then
    select c.id into v_customer from public.customers c
     where c.barbershop_id = p_barbershop_id and c.phone = p_phone;
  end if;
  select c.name into v_cname from public.customers c where c.id = v_customer;
  insert into public.customer_details (barbershop_id, customer_id, whatsapp_consent, whatsapp_consent_at, whatsapp_consent_source)
  values (p_barbershop_id, v_customer, coalesce(p_whatsapp_consent, false),
          case when p_whatsapp_consent then now() end, case when p_whatsapp_consent then btrim(p_consent_source) end)
  on conflict (customer_id) do update
     set whatsapp_consent = true, whatsapp_consent_at = now(), whatsapp_consent_source = btrim(p_consent_source)
   where coalesce(p_whatsapp_consent, false) and not public.customer_details.whatsapp_consent;

  select count(*) into v_pending from public.appointments a
   where a.customer_id = v_customer and a.status = 'pending' and a.expires_at > now();
  if v_pending >= c_max_pending then raise exception 'too_many_pending' using errcode = 'BF429'; end if;

  v_exp := now() + make_interval(mins => v_exp_min);
  begin
    insert into public.appointments (barbershop_id, customer_id, professional_id, service_id, starts_at, ends_at, status,
      price_snapshot, duration_snapshot_minutes, service_name_snapshot, professional_name_snapshot,
      customer_name_snapshot, customer_phone_snapshot, expires_at, origin)
    values (p_barbershop_id, v_customer, p_professional_id, v_primary_service, v_slot.slot_starts_at, v_slot.slot_ends_at, 'pending',
      v_slot.slot_price, v_slot.slot_duration_minutes, v_svc_name, v_pro_name, v_cname, p_phone, v_exp, 'public')
    returning id into v_id;

    insert into public.appointment_services
      (barbershop_id, appointment_id, service_id, position, service_name_snapshot, price_snapshot, duration_snapshot_minutes)
    select p_barbershop_id, v_id, ps.service_id, requested.ordinality::smallint, sv.name, ps.price, ps.duration_minutes
      from unnest(p_service_ids) with ordinality requested(service_id, ordinality)
      join public.professional_services ps
        on ps.barbershop_id = p_barbershop_id and ps.professional_id = p_professional_id
       and ps.service_id = requested.service_id and ps.active
      join public.services sv on sv.barbershop_id = ps.barbershop_id and sv.id = ps.service_id and sv.active;
    get diagnostics v_count = row_count;
    if v_count <> cardinality(p_service_ids) then raise exception 'slot_unavailable' using errcode = 'BF410'; end if;
  exception when exclusion_violation then
    raise exception 'slot_unavailable' using errcode = 'BF410';
  end;

  select * into v_tok from private.new_token();
  insert into public.appointment_access_tokens (barbershop_id, appointment_id, token_hash, purpose, expires_at)
  values (p_barbershop_id, v_id, v_tok.hash, 'manage', v_slot.slot_ends_at + interval '24 hours');
  return query select v_id, v_tok.raw, v_exp;
end;
$$;
revoke all on function public.create_public_appointment_multi_services(uuid, uuid, uuid[], timestamptz, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.create_public_appointment_multi_services(uuid, uuid, uuid[], timestamptz, text, text, boolean, text) to service_role;

-- Reagendamento mantém exatamente a seleção original de serviços.
create or replace function public.request_appointment_reschedule(p_token text, p_new_starts_at timestamptz)
returns table (appointment_id uuid, access_token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_t record; v_o public.appointments%rowtype; v_hours int; v_exp_min int; v_tz text;
  v_slot record; v_id uuid; v_exp timestamptz; v_tok record; v_service_ids uuid[]; v_count integer;
begin
  select * into v_t from private.resolve_token(p_token);
  select * into v_o from public.appointments where id = v_t.resolved_appointment_id for update;
  if v_o.status <> 'confirmed' then raise exception 'invalid_state' using errcode = 'BF409'; end if;
  perform private.assert_operational(v_o.barbershop_id);
  select s.customer_cancellation_hours, s.pending_expiration_minutes, b.timezone
    into v_hours, v_exp_min, v_tz
    from public.barbershop_settings s join public.barbershops b on b.id = s.barbershop_id
   where s.barbershop_id = v_o.barbershop_id;
  if v_o.starts_at - now() < make_interval(hours => v_hours) then raise exception 'cancel_window_closed' using errcode = 'BF411'; end if;
  perform 1 from public.professionals p where p.id = v_o.professional_id for update;

  select array_agg(aps.service_id order by aps.position) into v_service_ids
    from public.appointment_services aps where aps.appointment_id = v_o.id;
  if coalesce(cardinality(v_service_ids), 0) = 0 then v_service_ids := array[v_o.service_id]; end if;

  select * into v_slot
    from private.compute_slots_multi_services(v_o.barbershop_id, v_o.professional_id, v_service_ids, (p_new_starts_at at time zone v_tz)::date) cs
   where cs.slot_starts_at = p_new_starts_at;
  if not found then raise exception 'slot_unavailable' using errcode = 'BF410'; end if;
  v_exp := now() + make_interval(mins => v_exp_min);
  begin
    insert into public.appointments (barbershop_id, customer_id, professional_id, service_id, starts_at, ends_at, status,
      price_snapshot, duration_snapshot_minutes, service_name_snapshot, professional_name_snapshot,
      customer_name_snapshot, customer_phone_snapshot, expires_at, rescheduled_from, origin)
    values (v_o.barbershop_id, v_o.customer_id, v_o.professional_id, v_service_ids[1], v_slot.slot_starts_at, v_slot.slot_ends_at, 'pending',
      v_slot.slot_price, v_slot.slot_duration_minutes, v_o.service_name_snapshot, v_o.professional_name_snapshot,
      v_o.customer_name_snapshot, v_o.customer_phone_snapshot, v_exp, v_o.id, 'public')
    returning id into v_id;

    insert into public.appointment_services
      (barbershop_id, appointment_id, service_id, position, service_name_snapshot, price_snapshot, duration_snapshot_minutes)
    select v_o.barbershop_id, v_id, ps.service_id, requested.ordinality::smallint, sv.name, ps.price, ps.duration_minutes
      from unnest(v_service_ids) with ordinality requested(service_id, ordinality)
      join public.professional_services ps
        on ps.barbershop_id = v_o.barbershop_id and ps.professional_id = v_o.professional_id
       and ps.service_id = requested.service_id and ps.active
      join public.services sv on sv.barbershop_id = ps.barbershop_id and sv.id = ps.service_id and sv.active;
    get diagnostics v_count = row_count;
    if v_count <> cardinality(v_service_ids) then raise exception 'slot_unavailable' using errcode = 'BF410'; end if;
  exception
    when exclusion_violation then raise exception 'slot_unavailable' using errcode = 'BF410';
    when unique_violation then raise exception 'reschedule_already_pending' using errcode = 'BF409';
  end;
  update public.appointment_access_tokens set used_at = coalesce(used_at, now()) where id = v_t.token_id;
  select * into v_tok from private.new_token();
  insert into public.appointment_access_tokens (barbershop_id, appointment_id, token_hash, purpose, expires_at)
  values (v_o.barbershop_id, v_id, v_tok.hash, 'manage', v_slot.slot_ends_at + interval '24 hours');
  return query select v_id, v_tok.raw, v_exp;
end;
$$;
revoke all on function public.request_appointment_reschedule(text, timestamptz) from public, anon, authenticated;
grant execute on function public.request_appointment_reschedule(text, timestamptz) to service_role;
