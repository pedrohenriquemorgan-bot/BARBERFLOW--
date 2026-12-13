-- Add a per-account rate limit to shared barbershop join-code lookups.
-- The code remains a request credential only; owner approval is still required.

create or replace function public.request_barbershop_access(p_code text)
returns table(request_id uuid, barbershop_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_hash text;
  v_shop_id uuid;
  v_shop_name text;
  v_name text;
  v_request_id uuid;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_uid and p.account_type in ('barber', 'business')
  ) then
    raise exception 'barber_account_required' using errcode = '42501';
  end if;

  if not public.hit_rate_limit('barber-join:' || v_uid::text, 60, 10) then
    raise exception 'join_rate_limited' using errcode = 'P0001';
  end if;

  if char_length(v_code) <> 22 or left(v_code, 2) <> 'BF' then
    raise exception 'invalid_join_code' using errcode = 'BF404';
  end if;

  v_hash := encode(sha256(convert_to(v_code, 'UTF8')), 'hex');
  select c.barbershop_id, b.name
    into v_shop_id, v_shop_name
    from public.barbershop_join_codes c
    join public.barbershops b on b.id = c.barbershop_id
   where c.code_hash = v_hash and c.active and b.status = 'active';

  if v_shop_id is null then
    raise exception 'invalid_join_code' using errcode = 'BF404';
  end if;
  perform private.assert_operational(v_shop_id);

  if exists (
    select 1 from public.memberships m
    where m.barbershop_id = v_shop_id and m.user_id = v_uid and m.status = 'active'
  ) then
    raise exception 'already_member' using errcode = '23505';
  end if;

  select r.id into v_request_id
    from public.barber_join_requests r
   where r.barbershop_id = v_shop_id and r.user_id = v_uid and r.status = 'pending';
  if v_request_id is not null then
    return query select v_request_id, v_shop_name;
    return;
  end if;

  select coalesce(nullif(btrim(p.full_name), ''), split_part(u.email, '@', 1))
    into v_name
    from auth.users u
    left join public.profiles p on p.id = u.id
   where u.id = v_uid;
  v_name := left(coalesce(v_name, 'Profissional'), 120);
  if char_length(v_name) < 2 then v_name := 'Profissional'; end if;

  insert into public.barber_join_requests(barbershop_id, user_id, professional_name)
  values (v_shop_id, v_uid, v_name)
  returning id into v_request_id;

  return query select v_request_id, v_shop_name;
end;
$$;

revoke all on function public.request_barbershop_access(text) from public, anon;
grant execute on function public.request_barbershop_access(text) to authenticated;
