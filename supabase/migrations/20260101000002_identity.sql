-- Identidade: profiles, barbershops, memberships, professionals, invitations.
-- RLS é habilitada junto com cada tabela (negação por padrão). Policies na migração 5.

-- ---------- profiles ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  full_name text check (full_name is null or char_length(btrim(full_name)) between 1 and 120),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------- barbershops ----------
create table public.barbershops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  slug text not null
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 60)
    check (slug not in ('admin','api','app','b','login','signup','auth','assets','static','www',
                        'support','suporte','painel','dashboard','onboarding','public','null','undefined')),
  description text check (description is null or char_length(description) <= 2000),
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  email text check (email is null or char_length(email) <= 254),
  address text check (address is null or char_length(address) <= 500),
  timezone text not null default 'America/Sao_Paulo',
  logo_url text,
  cover_url text,
  status text not null default 'active' check (status in ('active','suspended','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint barbershops_slug_key unique (slug)
);
alter table public.barbershops enable row level security;
create trigger barbershops_set_updated_at before update on public.barbershops
  for each row execute function private.set_updated_at();

create or replace function private.barbershops_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.owner_id is distinct from old.owner_id then
      raise exception 'owner_id is immutable; ownership transfer requires a dedicated procedure';
    end if;
    if new.timezone is not distinct from old.timezone then
      return new;
    end if;
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = new.timezone) then
    raise exception 'invalid timezone: %', new.timezone using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger barbershops_guard before insert or update on public.barbershops
  for each row execute function private.barbershops_guard();

-- ---------- memberships ----------
create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  role text not null check (role in ('owner','barber')),
  status text not null default 'active' check (status in ('active','pending','inactive')),
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint memberships_barbershop_user_key unique (barbershop_id, user_id),
  constraint memberships_barbershop_id_key unique (barbershop_id, id)
);
alter table public.memberships enable row level security;
create trigger memberships_set_updated_at before update on public.memberships
  for each row execute function private.set_updated_at();
create unique index memberships_one_owner_per_barbershop on public.memberships (barbershop_id) where role = 'owner';
create index memberships_user_active_idx on public.memberships (user_id, barbershop_id) where status = 'active';

create or replace function private.memberships_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.barbershop_id is distinct from old.barbershop_id
     or new.user_id is distinct from old.user_id
     or new.role is distinct from old.role then
    raise exception 'barbershop_id, user_id and role are immutable on memberships';
  end if;
  if old.role = 'owner' and new.status <> 'active' then
    raise exception 'owner membership cannot be deactivated';
  end if;
  return new;
end;
$$;
create trigger memberships_guard before update on public.memberships
  for each row execute function private.memberships_guard();

create or replace function private.memberships_no_owner_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role = 'owner' then
    raise exception 'owner membership cannot be deleted';
  end if;
  return old;
end;
$$;
create trigger memberships_no_owner_delete before delete on public.memberships
  for each row execute function private.memberships_no_owner_delete();

-- Toda barbearia exige membership owner ativo igual a owner_id (verificado ao fim da transação).
create or replace function private.check_owner_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.memberships m
    where m.barbershop_id = new.id and m.user_id = new.owner_id
      and m.role = 'owner' and m.status = 'active'
  ) then
    raise exception 'barbershop % requires an active owner membership matching owner_id', new.id
      using errcode = '23514';
  end if;
  return null;
end;
$$;
revoke all on function private.check_owner_membership() from public, anon, authenticated;
create constraint trigger barbershops_owner_membership_check
  after insert or update of owner_id on public.barbershops
  deferrable initially deferred
  for each row execute function private.check_owner_membership();

-- ---------- professionals ----------
create table public.professionals (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  membership_id uuid not null,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 120),
  bio text check (bio is null or char_length(bio) <= 1000),
  avatar_url text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint professionals_membership_fk foreign key (barbershop_id, membership_id)
    references public.memberships (barbershop_id, id) on delete restrict,
  constraint professionals_membership_key unique (membership_id),
  constraint professionals_barbershop_id_key unique (barbershop_id, id)
);
alter table public.professionals enable row level security;
create index professionals_barbershop_idx on public.professionals (barbershop_id);
create trigger professionals_set_updated_at before update on public.professionals
  for each row execute function private.set_updated_at();

create or replace function private.professionals_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.barbershop_id is distinct from old.barbershop_id or new.membership_id is distinct from old.membership_id then
    raise exception 'barbershop_id and membership_id are immutable on professionals';
  end if;
  return new;
end;
$$;
create trigger professionals_immutable before update on public.professionals
  for each row execute function private.professionals_immutable();

-- ---------- invitations ----------
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete restrict,
  email text not null check (email = lower(btrim(email)) and position('@' in email) > 1 and char_length(email) <= 254),
  role text not null default 'barber' check (role = 'barber'),
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
  invited_by uuid not null references public.profiles (id) on delete restrict,
  accepted_by uuid references public.profiles (id) on delete restrict,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint invitations_token_hash_key unique (token_hash),
  constraint invitations_expiry_check check (expires_at > created_at),
  constraint invitations_accept_consistency check ((status = 'accepted') = (accepted_by is not null and accepted_at is not null))
);
alter table public.invitations enable row level security;
create unique index invitations_one_pending_per_email on public.invitations (barbershop_id, email) where status = 'pending';
create index invitations_barbershop_idx on public.invitations (barbershop_id);
create index invitations_pending_expiry_idx on public.invitations (expires_at) where status = 'pending';
