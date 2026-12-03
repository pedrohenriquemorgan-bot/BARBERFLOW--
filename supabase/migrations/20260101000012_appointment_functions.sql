-- Motor de agendamentos. Funções públicas (cliente sem conta) só executáveis por service_role,
-- chamadas por Edge Function que aplica captcha e rate limit por IP (provedor de captcha: pendente).
-- Provisórios: 3 pendentes por cliente (PE-17); reagendamento só do mesmo profissional/serviço com preço vigente (PE-03);
-- cancelar a original cancela a pendente de reagendamento (PE-06); o novo horário não pode sobrepor a original;
-- cliente cancela confirmada até customer_cancellation_hours antes e não cancela pendente (AP-28).

-- ===== disponibilidade: fonte única da regra =====
create or replace function private.interval_is_free(
  p_barbershop_id uuid, p_professional_id uuid, p_starts timestamptz, p_ends timestamptz, p_exclude uuid default null)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_tz text; v_buf integer; v_ls timestamp; v_le timestamp; v_d date;
begin
  select b.timezone, s.buffer_minutes into v_tz, v_buf
    from public.barbershops b join public.barbershop_settings s on s.barbershop_id = b.id
   where b.id = p_barbershop_id;
  if v_tz is null or p_ends <= p_starts then return false; end if;
  v_ls := p_starts at time zone v_tz;
  v_le := p_ends at time zone v_tz;
  v_d := v_ls::date;
  if not exists (
    select 1 from public.working_hours wh
     where wh.barbershop_id = p_barbershop_id and wh.professional_id = p_professional_id and wh.active
       and wh.weekday = extract(dow from v_d)::int
       and v_d + wh.start_time <= v_ls and v_le <= v_d + wh.end_time) then
    return false;
  end if;
  if exists (select 1 from public.schedule_blocks b
              where b.professional_id = p_professional_id
                and tstzrange(b.starts_at, b.ends_at) && tstzrange(p_starts, p_ends)) then
    return false;
  end if;
  if exists (select 1 from public.appointments a
              where a.professional_id = p_professional_id and a.id is distinct from p_exclude
                and (a.status = 'confirmed' or (a.status = 'pending' and a.expires_at > now()))
                and p_starts < a.ends_at + make_interval(mins => v_buf)
                and p_ends + make_interval(mins => v_buf) > a.starts_at) then
    return false;
  end if;
  return true;
end;
$$;
revoke all on function private.interval_is_free(uuid, uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;

create or replace function private.compute_slots(p_barbershop_id uuid, p_professional_id uuid, p_service_id uuid, p_date date)
returns table (slot_starts_at timestamptz, slot_ends_at timestamptz, slot_price numeric, slot_duration_minutes integer)
language plpgsql stable security definer set search_path = '' as $$
declare v_tz text; v_step integer; v_min integer; v_max integer; v_price numeric; v_dur integer;
begin
  if not private.is_subscription_operational(p_barbershop_id) then return; end if;
  select b.timezone, s.slot_interval_minutes, s.minimum_advance_minutes, s.maximum_advance_days
    into v_tz, v_step, v_min, v_max
    from public.barbershops b join public.barbershop_settings s on s.barbershop_id = b.id where b.id = p_barbershop_id;
  select ps.price, ps.duration_minutes into v_price, v_dur
    from public.professional_services ps
    join public.professionals p on p.barbershop_id = ps.barbershop_id and p.id = ps.professional_id
    join public.memberships m on m.barbershop_id = p.barbershop_id and m.id = p.membership_id
    join public.services sv on sv.barbershop_id = ps.barbershop_id and sv.id = ps.service_id
   where ps.barbershop_id = p_barbershop_id and ps.professional_id = p_professional_id and ps.service_id = p_service_id
     and ps.active and p.active and sv.active and m.status = 'active';
  if not found or v_tz is null then return; end if;
  return query
    select slot.s, slot.s + make_interval(mins => v_dur), v_price, v_dur
      from public.working_hours wh
     cross join lateral generate_series(0, 1440 / v_step) g
     cross join lateral (
       select (((p_date + wh.start_time) + make_interval(mins => g * v_step)) at time zone v_tz) as s,
              ((p_date + wh.start_time) + make_interval(mins => g * v_step + v_dur)) as le) slot
     where wh.barbershop_id = p_barbershop_id and wh.professional_id = p_professional_id and wh.active
       and wh.weekday = extract(dow from p_date)::int
       and slot.le <= p_date + wh.end_time
       and slot.s >= now() + make_interval(mins => v_min)
       and slot.s <= now() + make_interval(days => v_max)
       and private.interval_is_free(p_barbershop_id, p_professional_id, slot.s, slot.s + make_interval(mins => v_dur))
     order by slot.s;
end;
$$;
revoke all on function private.compute_slots(uuid, uuid, uuid, date) from public, anon, authenticated;

create or replace function public.get_public_available_slots(p_barbershop_id uuid, p_professional_id uuid, p_service_id uuid, p_date date)
returns table (slot_starts_at timestamptz, slot_ends_at timestamptz, slot_price numeric, slot_duration_minutes integer)
language sql stable security definer set search_path = '' as $$
  select * from private.compute_slots(p_barbershop_id, p_professional_id, p_service_id, p_date);
$$;
revoke all on function public.get_public_available_slots(uuid, uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.get_public_available_slots(uuid, uuid, uuid, date) to service_role;

-- ===== utilitários =====
create or replace function private.can_manage_appointment(p_barbershop_id uuid, p_professional_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_barbershop_role(p_barbershop_id, 'owner') or private.is_own_professional(p_barbershop_id, p_professional_id);
$$;
revoke all on function private.can_manage_appointment(uuid, uuid) from public, anon;
grant execute on function private.can_manage_appointment(uuid, uuid) to authenticated;

create or replace function private.new_token(out raw text, out hash text)
language plpgsql set search_path = '' as $$
begin
  raw := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  hash := encode(sha256(convert_to(raw, 'UTF8')), 'hex');
end;
$$;
revoke all on function private.new_token() from public, anon, authenticated;

-- Resolve o token; erro único para inexistente/expirado/revogado (sem enumeração).
create or replace function private.resolve_token(p_token text)
returns table (token_id uuid, resolved_barbershop_id uuid, resolved_appointment_id uuid)
language plpgsql security definer set search_path = '' as $$
begin
  return query
    select t.id, t.barbershop_id, t.appointment_id from public.appointment_access_tokens t
     where t.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
       and t.revoked_at is null and t.expires_at > now();
  if not found then raise exception 'invalid_token' using errcode = 'BF401'; end if;
end;
$$;
revoke all on function private.resolve_token(text) from public, anon, authenticated;

-- ===== reserva pública =====
create or replace function public.create_public_appointment(
  p_barbershop_id uuid, p_professional_id uuid, p_service_id uuid, p_starts_at timestamptz,
  p_name text, p_phone text, p_whatsapp_consent boolean default false, p_consent_source text default null)
returns table (appointment_id uuid, access_token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  c_max_pending constant int := 3;   -- provisório (PE-17)
  v_tz text; v_exp_min int; v_slot record; v_customer uuid; v_pending int;
  v_pro_name text; v_svc_name text; v_id uuid; v_exp timestamptz; v_tok record; v_cname text;
begin
  perform private.assert_operational(p_barbershop_id);
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' or char_length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_whatsapp_consent and coalesce(btrim(p_consent_source), '') = '' then
    raise exception 'consent_source_required' using errcode = '22023';
  end if;
  -- serializa reservas do mesmo profissional
  select p.display_name into v_pro_name from public.professionals p
   where p.id = p_professional_id and p.barbershop_id = p_barbershop_id and p.active for update;
  if not found then raise exception 'slot_unavailable' using errcode = 'BF410'; end if;
  select b.timezone, s.pending_expiration_minutes into v_tz, v_exp_min
    from public.barbershops b join public.barbershop_settings s on s.barbershop_id = b.id where b.id = p_barbershop_id;
  select * into v_slot from private.compute_slots(p_barbershop_id, p_professional_id, p_service_id, (p_starts_at at time zone v_tz)::date) cs
   where cs.slot_starts_at = p_starts_at;
  if not found then raise exception 'slot_unavailable' using errcode = 'BF410'; end if;
  select sv.name into v_svc_name from public.services sv where sv.id = p_service_id and sv.barbershop_id = p_barbershop_id;

  insert into public.customers (barbershop_id, name, phone) values (p_barbershop_id, btrim(p_name), p_phone)
  on conflict (barbershop_id, phone) do nothing returning id into v_customer;
  if v_customer is null then   -- cliente existente: o cadastro NÃO é alterado pela reserva pública
    select c.id into v_customer from public.customers c where c.barbershop_id = p_barbershop_id and c.phone = p_phone;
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
    values (p_barbershop_id, v_customer, p_professional_id, p_service_id, v_slot.slot_starts_at, v_slot.slot_ends_at, 'pending',
      v_slot.slot_price, v_slot.slot_duration_minutes, v_svc_name, v_pro_name, v_cname, p_phone, v_exp, 'public')
    returning id into v_id;
  exception when exclusion_violation then
    raise exception 'slot_unavailable' using errcode = 'BF410';
  end;
  select * into v_tok from private.new_token();
  insert into public.appointment_access_tokens (barbershop_id, appointment_id, token_hash, purpose, expires_at)
  values (p_barbershop_id, v_id, v_tok.hash, 'manage', v_slot.slot_ends_at + interval '24 hours');
  return query select v_id, v_tok.raw, v_exp;
end;
$$;
revoke all on function public.create_public_appointment(uuid, uuid, uuid, timestamptz, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.create_public_appointment(uuid, uuid, uuid, timestamptz, text, text, boolean, text) to service_role;

-- ===== aprovação (com reagendamento atômico) =====
create or replace function public.approve_appointment(p_appointment_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_a public.appointments%rowtype; v_o public.appointments%rowtype;
begin
  select * into v_a from public.appointments where id = p_appointment_id;
  if not found or not private.can_manage_appointment(v_a.barbershop_id, v_a.professional_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.assert_operational(v_a.barbershop_id);
  -- trava em ordem fixa de id (nova e original) para evitar deadlock
  perform 1 from public.appointments a
   where a.id in (p_appointment_id, coalesce(v_a.rescheduled_from, p_appointment_id)) order by a.id for update;
  select * into v_a from public.appointments where id = p_appointment_id;
  if v_a.status <> 'pending' then raise exception 'invalid_state' using errcode = 'BF409'; end if;
  if v_a.expires_at <= now() then
    update public.appointments set status = 'expired' where id = v_a.id;
    return 'expired';
  end if;
  if not private.interval_is_free(v_a.barbershop_id, v_a.professional_id, v_a.starts_at, v_a.ends_at, v_a.id) then
    raise exception 'slot_unavailable' using errcode = 'BF410';
  end if;
  if v_a.rescheduled_from is not null then
    select * into v_o from public.appointments where id = v_a.rescheduled_from;
    if v_o.status <> 'confirmed' or v_o.starts_at <= now() then
      raise exception 'original_not_confirmed' using errcode = 'BF409';
    end if;
    update public.appointments set status = 'cancelled', cancellation_reason = 'rescheduled' where id = v_o.id;
  end if;
  update public.appointments set status = 'confirmed' where id = v_a.id;
  return 'confirmed';
end;
$$;
revoke all on function public.approve_appointment(uuid) from public, anon;
grant execute on function public.approve_appointment(uuid) to authenticated;

create or replace function public.reject_appointment(p_appointment_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_a public.appointments%rowtype;
begin
  select * into v_a from public.appointments where id = p_appointment_id for update;
  if not found or not private.can_manage_appointment(v_a.barbershop_id, v_a.professional_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.assert_operational(v_a.barbershop_id);
  if v_a.status <> 'pending' then raise exception 'invalid_state' using errcode = 'BF409'; end if;
  update public.appointments set status = 'rejected', rejection_reason = nullif(btrim(p_reason), '') where id = v_a.id;
end;
$$;
revoke all on function public.reject_appointment(uuid, text) from public, anon;
grant execute on function public.reject_appointment(uuid, text) to authenticated;

-- cancelamento pela equipe: motivo obrigatório; cancela também reagendamento pendente da original
create or replace function public.cancel_appointment_by_staff(p_appointment_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_a public.appointments%rowtype;
begin
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = '22023'; end if;
  select * into v_a from public.appointments where id = p_appointment_id;
  if not found or not private.can_manage_appointment(v_a.barbershop_id, v_a.professional_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.assert_operational(v_a.barbershop_id);
  perform 1 from public.appointments a
   where a.id = p_appointment_id or a.rescheduled_from = p_appointment_id order by a.id for update;
  select * into v_a from public.appointments where id = p_appointment_id;
  if v_a.status not in ('pending','confirmed') then raise exception 'invalid_state' using errcode = 'BF409'; end if;
  update public.appointments set status = 'cancelled', cancellation_reason = btrim(p_reason)
   where rescheduled_from = p_appointment_id and status = 'pending';
  update public.appointments set status = 'cancelled', cancellation_reason = btrim(p_reason) where id = p_appointment_id;
end;
$$;
revoke all on function public.cancel_appointment_by_staff(uuid, text) from public, anon;
grant execute on function public.cancel_appointment_by_staff(uuid, text) to authenticated;

-- concluído / não compareceu: barbeiro responsável ou proprietário (AP-29). Caminho do admin global: PE-04 pendente.
create or replace function public.set_appointment_final_status(p_appointment_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_a public.appointments%rowtype;
begin
  if p_status not in ('completed','no_show') then raise exception 'invalid_status' using errcode = '22023'; end if;
  select * into v_a from public.appointments where id = p_appointment_id for update;
  if not found or not private.can_manage_appointment(v_a.barbershop_id, v_a.professional_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.assert_operational(v_a.barbershop_id);
  update public.appointments set status = p_status where id = v_a.id;   -- guard exige confirmed e início já passado
end;
$$;
revoke all on function public.set_appointment_final_status(uuid, text) from public, anon;
grant execute on function public.set_appointment_final_status(uuid, text) to authenticated;

-- agendamento manual do proprietário: nasce confirmed (AP-24), mesmas regras de disponibilidade
create or replace function public.create_manual_appointment(
  p_barbershop_id uuid, p_professional_id uuid, p_service_id uuid, p_starts_at timestamptz, p_name text, p_phone text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_price numeric; v_dur int; v_pro text; v_svc text; v_customer uuid; v_cname text; v_id uuid;
begin
  if not private.has_barbershop_role(p_barbershop_id, 'owner') then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.assert_operational(p_barbershop_id);
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' or char_length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select p.display_name into v_pro from public.professionals p
   where p.id = p_professional_id and p.barbershop_id = p_barbershop_id and p.active for update;
  select ps.price, ps.duration_minutes, sv.name into v_price, v_dur, v_svc
    from public.professional_services ps join public.services sv on sv.barbershop_id = ps.barbershop_id and sv.id = ps.service_id
   where ps.barbershop_id = p_barbershop_id and ps.professional_id = p_professional_id and ps.service_id = p_service_id
     and ps.active and sv.active;
  if v_pro is null or v_dur is null then raise exception 'slot_unavailable' using errcode = 'BF410'; end if;
  if p_starts_at < now() or not private.interval_is_free(p_barbershop_id, p_professional_id, p_starts_at, p_starts_at + make_interval(mins => v_dur)) then
    raise exception 'slot_unavailable' using errcode = 'BF410';
  end if;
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

-- ===== operações do cliente por token (service_role via Edge Function) =====
create or replace function public.get_appointment_by_token(p_token text)
returns table (status text, starts_at timestamptz, ends_at timestamptz, service_name text, professional_name text,
               barbershop_name text, barbershop_slug text, expires_at timestamptz, can_cancel boolean)
language plpgsql security definer set search_path = '' as $$
declare v_t record;
begin
  select * into v_t from private.resolve_token(p_token);
  return query
    select a.status, a.starts_at, a.ends_at, a.service_name_snapshot, a.professional_name_snapshot, b.name, b.slug, a.expires_at,
           (a.status = 'confirmed' and a.starts_at - now() >= make_interval(hours => s.customer_cancellation_hours))
      from public.appointments a
      join public.barbershops b on b.id = a.barbershop_id
      join public.barbershop_settings s on s.barbershop_id = a.barbershop_id
     where a.id = v_t.resolved_appointment_id;
end;
$$;
revoke all on function public.get_appointment_by_token(text) from public, anon, authenticated;
grant execute on function public.get_appointment_by_token(text) to service_role;

create or replace function public.cancel_appointment_by_token(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_t record; v_a public.appointments%rowtype; v_hours int;
begin
  select * into v_t from private.resolve_token(p_token);
  select * into v_a from public.appointments where id = v_t.resolved_appointment_id for update;
  if v_a.status <> 'confirmed' then raise exception 'invalid_state' using errcode = 'BF409'; end if;   -- pendente não é cancelável pelo cliente
  select s.customer_cancellation_hours into v_hours from public.barbershop_settings s where s.barbershop_id = v_a.barbershop_id;
  if v_a.starts_at - now() < make_interval(hours => v_hours) then
    raise exception 'cancel_window_closed' using errcode = 'BF411';
  end if;
  perform set_config('barberflow.actor_type', 'public', true);
  update public.appointments set status = 'cancelled', cancellation_reason = 'cancelled_by_customer'
   where rescheduled_from = v_a.id and status = 'pending';
  update public.appointments set status = 'cancelled', cancellation_reason = 'cancelled_by_customer' where id = v_a.id;
  update public.appointment_access_tokens set used_at = coalesce(used_at, now()) where id = v_t.token_id;
end;
$$;
revoke all on function public.cancel_appointment_by_token(text) from public, anon, authenticated;
grant execute on function public.cancel_appointment_by_token(text) to service_role;

create or replace function public.request_appointment_reschedule(p_token text, p_new_starts_at timestamptz)
returns table (appointment_id uuid, access_token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_t record; v_o public.appointments%rowtype; v_hours int; v_exp_min int; v_tz text; v_slot record; v_id uuid; v_exp timestamptz; v_tok record;
begin
  select * into v_t from private.resolve_token(p_token);
  select * into v_o from public.appointments where id = v_t.resolved_appointment_id for update;
  if v_o.status <> 'confirmed' then raise exception 'invalid_state' using errcode = 'BF409'; end if;
  perform private.assert_operational(v_o.barbershop_id);
  select s.customer_cancellation_hours, s.pending_expiration_minutes, b.timezone into v_hours, v_exp_min, v_tz
    from public.barbershop_settings s join public.barbershops b on b.id = s.barbershop_id where s.barbershop_id = v_o.barbershop_id;
  if v_o.starts_at - now() < make_interval(hours => v_hours) then raise exception 'cancel_window_closed' using errcode = 'BF411'; end if;
  perform 1 from public.professionals p where p.id = v_o.professional_id for update;
  select * into v_slot from private.compute_slots(v_o.barbershop_id, v_o.professional_id, v_o.service_id, (p_new_starts_at at time zone v_tz)::date) cs
   where cs.slot_starts_at = p_new_starts_at;
  if not found then raise exception 'slot_unavailable' using errcode = 'BF410'; end if;
  v_exp := now() + make_interval(mins => v_exp_min);
  begin
    insert into public.appointments (barbershop_id, customer_id, professional_id, service_id, starts_at, ends_at, status,
      price_snapshot, duration_snapshot_minutes, service_name_snapshot, professional_name_snapshot,
      customer_name_snapshot, customer_phone_snapshot, expires_at, rescheduled_from, origin)
    values (v_o.barbershop_id, v_o.customer_id, v_o.professional_id, v_o.service_id, v_slot.slot_starts_at, v_slot.slot_ends_at, 'pending',
      v_slot.slot_price, v_slot.slot_duration_minutes, v_o.service_name_snapshot, v_o.professional_name_snapshot,
      v_o.customer_name_snapshot, v_o.customer_phone_snapshot, v_exp, v_o.id, 'public')
    returning id into v_id;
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

-- ===== job (A): expira pendentes vencidos =====
create or replace function private.expire_pending_appointments(p_batch integer default 500)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  with due as (
    select id from public.appointments where status = 'pending' and expires_at <= now()
     order by expires_at limit p_batch for update skip locked
  ), upd as (
    update public.appointments a set status = 'expired' from due where a.id = due.id returning 1
  ) select count(*) into v_count from upd;
  return v_count;
end;
$$;
revoke all on function private.expire_pending_appointments(integer) from public, anon, authenticated;
grant execute on function private.expire_pending_appointments(integer) to service_role;
