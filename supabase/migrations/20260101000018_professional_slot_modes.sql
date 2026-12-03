-- Preferência individual de frequência dos horários por profissional.
-- O padrão é de uma hora; o modo flexível usa a duração do serviço.

alter table public.professionals
  add column slot_mode text not null default 'hourly'
  check (slot_mode in ('hourly', 'flexible'));

grant update (slot_mode) on public.professionals to authenticated;

create or replace function private.compute_slots(
  p_barbershop_id uuid,
  p_professional_id uuid,
  p_service_id uuid,
  p_date date
)
returns table (
  slot_starts_at timestamptz,
  slot_ends_at timestamptz,
  slot_price numeric,
  slot_duration_minutes integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_step integer;
  v_min integer;
  v_max integer;
  v_price numeric;
  v_dur integer;
  v_slot_mode text;
begin
  if not private.is_subscription_operational(p_barbershop_id) then
    return;
  end if;

  select b.timezone, s.minimum_advance_minutes, s.maximum_advance_days
    into v_tz, v_min, v_max
    from public.barbershops b
    join public.barbershop_settings s on s.barbershop_id = b.id
   where b.id = p_barbershop_id;

  select ps.price, ps.duration_minutes, p.slot_mode
    into v_price, v_dur, v_slot_mode
    from public.professional_services ps
    join public.professionals p
      on p.barbershop_id = ps.barbershop_id
     and p.id = ps.professional_id
    join public.memberships m
      on m.barbershop_id = p.barbershop_id
     and m.id = p.membership_id
    join public.services sv
      on sv.barbershop_id = ps.barbershop_id
     and sv.id = ps.service_id
   where ps.barbershop_id = p_barbershop_id
     and ps.professional_id = p_professional_id
     and ps.service_id = p_service_id
     and ps.active
     and p.active
     and sv.active
     and m.status = 'active';

  if not found or v_tz is null then
    return;
  end if;

  v_step := case
    when v_slot_mode = 'flexible' then v_dur
    else 60
  end;

  return query
    select
      slot.s,
      slot.s + make_interval(mins => v_dur),
      v_price,
      v_dur
    from public.working_hours wh
    cross join lateral generate_series(0, 1440 / v_step) as gs(n)
    cross join lateral (
      select
        (((p_date + wh.start_time)
          + make_interval(mins => gs.n * v_step)) at time zone v_tz) as s,
        ((p_date + wh.start_time)
          + make_interval(mins => gs.n * v_step + v_dur)) as le
    ) slot
    where wh.barbershop_id = p_barbershop_id
      and wh.professional_id = p_professional_id
      and wh.active
      and wh.weekday = extract(dow from p_date)::int
      and slot.le <= p_date + wh.end_time
      and slot.s >= now() + make_interval(mins => v_min)
      and slot.s <= now() + make_interval(days => v_max)
      and private.interval_is_free(
        p_barbershop_id,
        p_professional_id,
        slot.s,
        slot.s + make_interval(mins => v_dur)
      )
    order by slot.s;
end;
$$;

revoke all on function private.compute_slots(uuid, uuid, uuid, date)
  from public, anon, authenticated;

-- Agendamento manual usando as mesmas regras de disponibilidade.
create or replace function public.create_manual_appointment(
  p_barbershop_id uuid, p_professional_id uuid, p_service_id uuid, p_starts_at timestamptz, p_name text, p_phone text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_price numeric; v_dur int; v_pro text; v_svc text;
  v_customer uuid; v_cname text; v_id uuid;
  v_slot record; v_tz text;
begin
  if not private.has_barbershop_role(p_barbershop_id, 'owner') then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.assert_operational(p_barbershop_id);
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' or char_length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select p.display_name into v_pro from public.professionals p
   where p.id = p_professional_id and p.barbershop_id = p_barbershop_id and p.active for update;
  if not found then raise exception 'slot_unavailable' using errcode = 'BF410'; end if;

  select b.timezone into v_tz
    from public.barbershops b
   where b.id = p_barbershop_id;

  select * into v_slot
    from private.compute_slots(
      p_barbershop_id,
      p_professional_id,
      p_service_id,
      (p_starts_at at time zone v_tz)::date
    ) cs
   where cs.slot_starts_at = p_starts_at;

  if not found then raise exception 'slot_unavailable' using errcode = 'BF410'; end if;

  v_price := v_slot.slot_price;
  v_dur := v_slot.slot_duration_minutes;

  select sv.name into v_svc
    from public.professional_services ps
    join public.services sv
      on sv.barbershop_id = ps.barbershop_id
     and sv.id = ps.service_id
   where ps.barbershop_id = p_barbershop_id
     and ps.professional_id = p_professional_id
     and ps.service_id = p_service_id
     and ps.active
     and sv.active;

  if v_svc is null then raise exception 'slot_unavailable' using errcode = 'BF410'; end if;
  insert into public.customers (barbershop_id, name, phone) values (p_barbershop_id, btrim(p_name), p_phone)
  on conflict (barbershop_id, phone) do nothing returning id into v_customer;
  if v_customer is null then
    select c.id into v_customer from public.customers c where c.barbershop_id = p_barbershop_id and c.phone = p_phone;
  end if;
  select c.name into v_cname from public.customers c where c.id = v_customer;
  begin
    insert into public.appointments (barbershop_id, customer_id, professional_id, service_id, starts_at, ends_at, status,
      price_snapshot, duration_snapshot_minutes, service_name_snapshot, professional_name_snapshot,
      customer_name_snapshot, customer_phone_snapshot, origin, created_by)
    values (p_barbershop_id, v_customer, p_professional_id, p_service_id, p_starts_at, p_starts_at + make_interval(mins => v_dur),
      'confirmed', v_price, v_dur, v_svc, v_pro, v_cname, p_phone, 'staff', (select auth.uid()))
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'slot_unavailable' using errcode = 'BF410';
  end;
  return v_id;
end;
$$;
revoke all on function public.create_manual_appointment(uuid, uuid, uuid, timestamptz, text, text) from public, anon;
grant execute on function public.create_manual_appointment(uuid, uuid, uuid, timestamptz, text, text) to authenticated;
