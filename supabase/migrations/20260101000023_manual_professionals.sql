-- Allow owner-managed professionals without a BarberFlow login.
-- Existing invited/owner professionals remain linked to memberships.

alter table public.professionals
  alter column membership_id drop not null;

create or replace function public.create_manual_professional(
  p_barbershop_id uuid,
  p_display_name text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_name text := btrim(coalesce(p_display_name, ''));
begin
  if not private.has_barbershop_role(p_barbershop_id, 'owner') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform private.assert_operational(p_barbershop_id);

  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  insert into public.professionals (barbershop_id, membership_id, display_name)
  values (p_barbershop_id, null, v_name)
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.create_manual_professional(uuid, text) from public, anon;
grant execute on function public.create_manual_professional(uuid, text) to authenticated;

-- Public availability must include manual professionals (membership_id IS NULL).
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
    left join public.memberships m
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
     and (p.membership_id is null or m.status = 'active');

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

-- The public catalog also includes manual professionals without memberships.
create or replace function public.get_public_barbershop(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_b public.barbershops%rowtype;
begin
  select *
    into v_b
    from public.barbershops
   where slug = lower(btrim(p_slug))
     and status = 'active';

  if not found or not private.is_subscription_operational(v_b.id) then
    return null;
  end if;

  return jsonb_build_object(
    'barbershop', jsonb_build_object(
      'id', v_b.id,
      'name', v_b.name,
      'slug', v_b.slug,
      'description', v_b.description,
      'phone', v_b.phone,
      'address', v_b.address,
      'instagram_url', v_b.instagram_url,
      'postal_code', v_b.postal_code,
      'street', v_b.street,
      'street_number', v_b.street_number,
      'address_complement', v_b.address_complement,
      'neighborhood', v_b.neighborhood,
      'city', v_b.city,
      'state', v_b.state,
      'latitude', v_b.latitude,
      'longitude', v_b.longitude,
      'logo_url', v_b.logo_url,
      'cover_url', v_b.cover_url,
      'timezone', v_b.timezone
    ),
    'professionals', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'display_name', p.display_name,
          'bio', p.bio,
          'avatar_url', p.avatar_url,
          'services', (
            select coalesce(
              jsonb_agg(
                jsonb_build_object(
                  'service_id', ps.service_id,
                  'name', sv.name,
                  'description', sv.description,
                  'price', ps.price,
                  'duration_minutes', ps.duration_minutes
                ) order by sv.name
              ),
              '[]'::jsonb
            )
            from public.professional_services ps
            join public.services sv
              on sv.barbershop_id = ps.barbershop_id
             and sv.id = ps.service_id
            where ps.barbershop_id = p.barbershop_id
              and ps.professional_id = p.id
              and ps.active
              and sv.active
          )
        ) order by p.display_name
      )
      from public.professionals p
      left join public.memberships m
        on m.barbershop_id = p.barbershop_id
       and m.id = p.membership_id
      where p.barbershop_id = v_b.id
        and p.active
        and (p.membership_id is null or m.status = 'active')
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_barbershop(text) from public, anon, authenticated;
grant execute on function public.get_public_barbershop(text) to service_role;
