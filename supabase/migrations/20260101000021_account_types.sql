-- Trusted account classification for customer and business identities.
-- This migration is committed to source only; do not apply automatically.

alter table public.profiles
  add column account_type text not null default 'business'
  check (account_type in ('business', 'customer'));

comment on column public.profiles.account_type is
  'Server-managed account category. Existing accounts remain business; new customer signups are classified by the auth trigger.';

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
      else 'business'
    end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Users may read their account type but cannot promote/demote themselves.
create or replace function private.profiles_account_type_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.account_type is distinct from old.account_type
     and (select auth.uid()) is not null then
    raise exception 'account_type is managed by the platform' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_account_type_guard
  before update on public.profiles
  for each row execute function private.profiles_account_type_guard();

-- A customer identity cannot create a business through the privileged RPC.
-- Existing business accounts and invited professionals remain compatible.
create or replace function private.barbershops_business_account_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' and v_uid is not null then
    if new.owner_id is distinct from v_uid then
      raise exception 'barbershop owner must match the authenticated user' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.profiles p
      where p.id = v_uid and p.account_type = 'business'
    ) then
      raise exception 'business_account_required' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create trigger barbershops_business_account_guard
  before insert on public.barbershops
  for each row execute function private.barbershops_business_account_guard();

-- A customer account also cannot join a barbershop as a barber through an invitation.
create or replace function private.memberships_business_account_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = new.user_id and p.account_type = 'business'
  ) then
    raise exception 'business_account_required' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger memberships_business_account_guard
  before insert on public.memberships
  for each row execute function private.memberships_business_account_guard();

revoke all on function private.profiles_account_type_guard() from public, anon, authenticated;
revoke all on function private.barbershops_business_account_guard() from public, anon, authenticated;
revoke all on function private.memberships_business_account_guard() from public, anon, authenticated;
