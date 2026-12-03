-- Administração global e suporte. Toda função exige sessão com MFA (aal2) via private.is_platform_admin.
-- Provisórios: support lê/atende apenas chamados (matriz PE-22); sem acesso excepcional a dados de barbearias (PE-23);
-- ação do admin sobre estado de agendamento exige permissão especial + justificativa + auditoria (diretriz PE-04).
-- Primeiro super_admin: inserção manual controlada (ver README). Sem gateway: nenhuma função de ativar assinatura aqui.

alter table public.admin_users add column can_override_appointments boolean not null default false;

-- ---------- chamados ----------
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid references public.barbershops (id) on delete restrict,
  created_by uuid not null references public.profiles (id) on delete restrict,
  assigned_to uuid references public.profiles (id) on delete restrict,
  subject text not null check (char_length(btrim(subject)) between 3 and 150),
  description text not null check (char_length(description) between 3 and 4000),
  category text not null default 'general' check (category in ('general','billing','technical','account')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'open' check (status in ('open','in_progress','waiting_customer','resolved','closed')),
  resolution text check (resolution is null or char_length(resolution) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.support_tickets enable row level security;
revoke all on table public.support_tickets from anon, authenticated;
create index support_tickets_status_idx on public.support_tickets (status, priority);
create index support_tickets_creator_idx on public.support_tickets (created_by);
create trigger support_tickets_set_updated_at before update on public.support_tickets for each row execute function private.set_updated_at();
create trigger support_tickets_keys before update on public.support_tickets for each row execute function private.catalog_keys_guard('created_by','barbershop_id');
create trigger support_tickets_audit after insert or update on public.support_tickets for each row execute function private.audit_row_change();

grant select on public.support_tickets to authenticated;
grant insert (barbershop_id, created_by, subject, description, category, priority) on public.support_tickets to authenticated;
grant update (status, assigned_to, resolution, priority) on public.support_tickets to authenticated;
create policy st_select on public.support_tickets for select to authenticated
  using (created_by = (select auth.uid()) or private.is_platform_admin());
-- abre chamado: o próprio usuário; se citar barbearia, precisa ser membro ativo dela
create policy st_insert on public.support_tickets for insert to authenticated
  with check (created_by = (select auth.uid()) and (barbershop_id is null or private.is_active_member(barbershop_id)));
create policy st_update on public.support_tickets for update to authenticated
  using (private.is_platform_admin()) with check (private.is_platform_admin());

-- ---------- ações do super_admin (todas auditadas com motivo) ----------
create or replace function public.admin_upsert_plan(p_id uuid, p_name text, p_description text, p_price numeric, p_max_professionals integer, p_active boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_old jsonb;
begin
  if not private.is_platform_admin('super_admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_id is null then
    insert into public.plans (name, description, price, max_professionals, active) values (btrim(p_name), p_description, p_price, p_max_professionals, p_active)
    returning id into v_id;
  else
    select to_jsonb(p) into v_old from public.plans p where p.id = p_id;
    update public.plans set name = btrim(p_name), description = p_description, price = p_price, max_professionals = p_max_professionals, active = p_active
     where id = p_id returning id into v_id;
  end if;
  perform private.write_audit_log(null, 'platform_admin', 'plans.upsert', 'plans', v_id, v_old, jsonb_build_object('name', p_name, 'price', p_price, 'max_professionals', p_max_professionals, 'active', p_active), null, 'function');
  return v_id;
end;
$$;
revoke all on function public.admin_upsert_plan(uuid, text, text, numeric, integer, boolean) from public, anon;
grant execute on function public.admin_upsert_plan(uuid, text, text, numeric, integer, boolean) to authenticated;

create or replace function public.admin_set_barbershop_status(p_barbershop_id uuid, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  if not private.is_platform_admin('super_admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status not in ('active','suspended','closed') or char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'invalid_input' using errcode = '22023'; end if;
  select status into v_old from public.barbershops where id = p_barbershop_id for update;
  if not found then raise exception 'not_found' using errcode = 'BF404'; end if;
  update public.barbershops set status = p_status where id = p_barbershop_id;
  perform private.write_audit_log(p_barbershop_id, 'platform_admin', 'barbershops.set_status', 'barbershops', p_barbershop_id,
          jsonb_build_object('status', v_old), jsonb_build_object('status', p_status), btrim(p_reason), 'function');
end;
$$;
revoke all on function public.admin_set_barbershop_status(uuid, text, text) from public, anon;
grant execute on function public.admin_set_barbershop_status(uuid, text, text) to authenticated;

create or replace function public.admin_override_appointment_status(p_appointment_id uuid, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_a public.appointments%rowtype;
begin
  if not private.is_platform_admin('super_admin')
     or not exists (select 1 from public.admin_users a where a.user_id = (select auth.uid()) and a.status = 'active' and a.can_override_appointments) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_status not in ('completed','no_show') or char_length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'invalid_input' using errcode = '22023'; end if;
  select * into v_a from public.appointments where id = p_appointment_id for update;
  if not found then raise exception 'not_found' using errcode = 'BF404'; end if;
  perform set_config('barberflow.actor_type', 'platform_admin', true);
  update public.appointments set status = p_status where id = v_a.id;
  perform private.write_audit_log(v_a.barbershop_id, 'platform_admin', 'appointments.admin_override', 'appointments', v_a.id,
          jsonb_build_object('status', v_a.status), jsonb_build_object('status', p_status), btrim(p_reason), 'function');
end;
$$;
revoke all on function public.admin_override_appointment_status(uuid, text, text) from public, anon;
grant execute on function public.admin_override_appointment_status(uuid, text, text) to authenticated;

-- Visão agregada para o painel global (sem dados pessoais)
create or replace function public.admin_platform_metrics()
returns table (barbershops_total bigint, barbershops_active bigint, trialing bigint, active_subscriptions bigint, blocked bigint, past_due bigint)
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.barbershops), (select count(*) from public.barbershops where status = 'active'),
         (select count(*) from public.subscriptions where status = 'trialing'), (select count(*) from public.subscriptions where status = 'active'),
         (select count(*) from public.subscriptions where status = 'blocked'), (select count(*) from public.subscriptions where status = 'past_due')
  where private.is_platform_admin();
$$;
revoke all on function public.admin_platform_metrics() from public, anon;
grant execute on function public.admin_platform_metrics() to authenticated;
