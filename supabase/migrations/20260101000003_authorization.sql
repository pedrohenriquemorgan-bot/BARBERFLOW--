-- Administração global (admin_users) e funções de autorização usadas pelas policies RLS.
-- Funções ficam no schema private (não expostas pela API REST/RPC).

create table public.admin_users (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  role text not null check (role in ('super_admin','support')),
  status text not null default 'active' check (status in ('active','inactive','suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admin_users_user_key unique (user_id)
);
alter table public.admin_users enable row level security;
revoke all on table public.admin_users from anon, authenticated;
create trigger admin_users_set_updated_at before update on public.admin_users
  for each row execute function private.set_updated_at();

-- Nunca permitir ficar sem super_admin ativo.
create or replace function private.admin_users_keep_last_super_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role = 'super_admin' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'super_admin' or new.status <> 'active')
     and not exists (
       select 1 from public.admin_users a
       where a.role = 'super_admin' and a.status = 'active' and a.id <> old.id
     ) then
    raise exception 'cannot remove or deactivate the last active super_admin';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger admin_users_keep_last_super_admin before update or delete on public.admin_users
  for each row execute function private.admin_users_keep_last_super_admin();

-- ---------- autorização ----------
create or replace function private.is_active_member(p_barbershop_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.barbershop_id = p_barbershop_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  );
$$;

create or replace function private.has_barbershop_role(p_barbershop_id uuid, p_role text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.barbershop_id = p_barbershop_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role = p_role
  );
$$;

create or replace function private.is_own_professional(p_barbershop_id uuid, p_professional_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.professionals p
    join public.memberships m
      on m.barbershop_id = p.barbershop_id and m.id = p.membership_id
    where p.barbershop_id = p_barbershop_id
      and p.id = p_professional_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  );
$$;

-- Admin global: exige registro ativo E sessão com MFA (aal2). Consulta o status a cada chamada (sem cache).
create or replace function private.is_platform_admin(p_role text default null)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    and exists (
      select 1 from public.admin_users a
      where a.user_id = (select auth.uid())
        and a.status = 'active'
        and (p_role is null or a.role = p_role)
    );
$$;

revoke all on function private.is_active_member(uuid) from public, anon;
revoke all on function private.has_barbershop_role(uuid, text) from public, anon;
revoke all on function private.is_own_professional(uuid, uuid) from public, anon;
revoke all on function private.is_platform_admin(text) from public, anon;
grant execute on function private.is_active_member(uuid) to authenticated;
grant execute on function private.has_barbershop_role(uuid, text) to authenticated;
grant execute on function private.is_own_professional(uuid, uuid) to authenticated;
grant execute on function private.is_platform_admin(text) to authenticated;
