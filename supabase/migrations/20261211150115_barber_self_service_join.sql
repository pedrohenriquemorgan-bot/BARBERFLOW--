-- Self-service professional onboarding with reusable barbershop codes and owner approval.
-- The code only creates a request; it never grants membership or access by itself.

alter table public.profiles
  drop constraint if exists profiles_account_type_check;

alter table public.profiles
  add constraint profiles_account_type_check
  check (account_type in ('business', 'customer', 'barber'));

comment on column public.profiles.account_type is
  'Server-managed account category: business, barber, or customer. Membership role still controls authorization.';

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, account_type)
  values (
    new.id,
    nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120), ''),
    case
      when new.raw_user_meta_data ->> 'account_type' = 'customer' then 'customer'
      when new.raw_user_meta_data ->> 'account_type' = 'barber' then 'barber'
      else 'business'
    end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Barber accounts may request membership; customer accounts cannot.
-- Business accounts remain eligible so an existing account can join another shop.
create or replace function private.memberships_business_account_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = new.user_id
      and p.account_type in ('business', 'barber')
  ) then
    raise exception 'business_account_required' using errcode = '42501';
  end if;
  return new;
end;
$$;

create table public.barbershop_join_codes (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete restrict,
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  active boolean not null default true,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table public.barbershop_join_codes enable row level security;
revoke all on table public.barbershop_join_codes from anon, authenticated;
create unique index barbershop_join_codes_one_active
  on public.barbershop_join_codes(barbershop_id) where active;
create index barbershop_join_codes_lookup on public.barbershop_join_codes(code_hash) where active;

create table public.barber_join_requests (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  professional_name text not null check (char_length(btrim(professional_name)) between 2 and 120),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete restrict,
  professional_id uuid references public.professionals(id) on delete set null,
  constraint barber_join_requests_review_consistency
    check ((status = 'pending' and reviewed_at is null and reviewed_by is null)
      or (status <> 'pending' and reviewed_at is not null and reviewed_by is not null))
);
alter table public.barber_join_requests enable row level security;
revoke all on table public.barber_join_requests from anon, authenticated;
grant select on public.barber_join_requests to authenticated;
create unique index barber_join_requests_one_pending
  on public.barber_join_requests(barbershop_id, user_id) where status = 'pending';
create index barber_join_requests_shop_pending
  on public.barber_join_requests(barbershop_id, requested_at desc) where status = 'pending';
create policy barber_join_requests_select
  on public.barber_join_requests for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.has_barbershop_role(barbershop_id, 'owner')
  );

create or replace function public.generate_barbershop_join_code(p_barbershop_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_hash text;
begin
  if (select auth.uid()) is null
     or not private.has_barbershop_role(p_barbershop_id, 'owner') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.assert_operational(p_barbershop_id);

  update public.barbershop_join_codes
     set active = false, revoked_at = now()
   where barbershop_id = p_barbershop_id and active;

  v_code := 'BF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 20));
  v_hash := encode(sha256(convert_to(replace(v_code, '-', ''), 'UTF8')), 'hex');

  insert into public.barbershop_join_codes(barbershop_id, code_hash, created_by)
  values (p_barbershop_id, v_hash, (select auth.uid()));

  return v_code;
end;
$$;
revoke all on function public.generate_barbershop_join_code(uuid) from public, anon;
grant execute on function public.generate_barbershop_join_code(uuid) to authenticated;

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

create or replace function public.get_my_barber_join_requests()
returns table(
  request_id uuid,
  barbershop_id uuid,
  barbershop_name text,
  status text,
  requested_at timestamptz,
  reviewed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.barbershop_id, b.name, r.status, r.requested_at, r.reviewed_at
    from public.barber_join_requests r
    join public.barbershops b on b.id = r.barbershop_id
   where r.user_id = (select auth.uid())
   order by r.requested_at desc
   limit 20;
$$;
revoke all on function public.get_my_barber_join_requests() from public, anon;
grant execute on function public.get_my_barber_join_requests() to authenticated;

create or replace function public.review_barber_join_request(
  p_request_id uuid,
  p_approve boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.barber_join_requests%rowtype;
  v_membership_id uuid;
  v_professional_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  select * into v_request
    from public.barber_join_requests
   where id = p_request_id
   for update;

  if not found
     or not private.has_barbershop_role(v_request.barbershop_id, 'owner') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'request_not_pending' using errcode = '23514';
  end if;

  if p_approve then
    perform private.assert_operational(v_request.barbershop_id);

    if exists (
      select 1 from public.memberships m
      where m.barbershop_id = v_request.barbershop_id
        and m.user_id = v_request.user_id
    ) then
      raise exception 'already_member' using errcode = '23505';
    end if;

    insert into public.memberships(barbershop_id, user_id, role, status, joined_at)
    values (v_request.barbershop_id, v_request.user_id, 'barber', 'active', now())
    returning id into v_membership_id;

    insert into public.professionals(barbershop_id, membership_id, display_name)
    values (v_request.barbershop_id, v_membership_id, v_request.professional_name)
    returning id into v_professional_id;

    update public.barber_join_requests
       set status = 'approved', reviewed_at = now(),
           reviewed_by = (select auth.uid()), professional_id = v_professional_id
     where id = v_request.id;

    return v_professional_id;
  end if;

  update public.barber_join_requests
     set status = 'rejected', reviewed_at = now(), reviewed_by = (select auth.uid())
   where id = v_request.id;

  return null;
end;
$$;
revoke all on function public.review_barber_join_request(uuid, boolean) from public, anon;
grant execute on function public.review_barber_join_request(uuid, boolean) to authenticated;
