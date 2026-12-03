-- Auditoria imutável. Escrita apenas por funções/triggers internas.

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid references public.barbershops (id) on delete restrict,
  actor_user_id uuid,                       -- sem FK: preserva o rastro mesmo após anonimização
  actor_type text not null check (actor_type in ('user','platform_admin','system','public')),
  action text not null check (char_length(action) between 1 and 100),
  entity_type text not null,
  entity_id uuid,
  old_data jsonb,
  new_data jsonb,
  reason text,
  origin text not null default 'database',
  ip_address inet,
  user_agent text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.audit_logs enable row level security;
revoke all on table public.audit_logs from anon, authenticated;
create index audit_logs_barbershop_created_idx on public.audit_logs (barbershop_id, created_at desc);
create index audit_logs_actor_created_idx on public.audit_logs (actor_user_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);

create or replace function private.audit_logs_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only';
end;
$$;
create trigger audit_logs_no_update_delete before update or delete on public.audit_logs
  for each row execute function private.audit_logs_immutable();
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function private.audit_logs_immutable();

-- Função para ações explícitas (motivo, origem). Não exposta à API.
create or replace function private.write_audit_log(
  p_barbershop_id uuid, p_actor_type text, p_action text, p_entity_type text,
  p_entity_id uuid, p_old jsonb, p_new jsonb, p_reason text default null, p_origin text default 'function'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.audit_logs (barbershop_id, actor_user_id, actor_type, action, entity_type, entity_id, old_data, new_data, reason, origin)
  values (p_barbershop_id, (select auth.uid()), p_actor_type, p_action, p_entity_type, p_entity_id, p_old, p_new, p_reason, p_origin)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function private.write_audit_log(uuid, text, text, text, uuid, jsonb, jsonb, text, text) from public, anon, authenticated;

-- Trigger genérico de mudança de linha. Argumentos = colunas a omitir (ex.: segredos).
create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb; v_new jsonb; i int;
  v_entity uuid; v_barbershop uuid; v_actor uuid := (select auth.uid());
begin
  if tg_op in ('UPDATE','DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT','UPDATE') then v_new := to_jsonb(new); end if;
  for i in 0 .. tg_nargs - 1 loop
    v_old := v_old - tg_argv[i];
    v_new := v_new - tg_argv[i];
  end loop;
  if tg_op = 'UPDATE' and (v_old - 'updated_at') = (v_new - 'updated_at') then
    return null;
  end if;
  v_entity := coalesce(v_new ->> 'id', v_old ->> 'id')::uuid;
  v_barbershop := case tg_table_name
    when 'barbershops' then v_entity
    else coalesce(v_new ->> 'barbershop_id', v_old ->> 'barbershop_id')::uuid
  end;
  insert into public.audit_logs (barbershop_id, actor_user_id, actor_type, action, entity_type, entity_id, old_data, new_data, origin)
  values (v_barbershop, v_actor, case when v_actor is null then 'system' else 'user' end,
          tg_table_name || '.' || lower(tg_op), tg_table_name, v_entity, v_old, v_new, 'trigger');
  return null;
end;
$$;
revoke all on function private.audit_row_change() from public, anon, authenticated;

create trigger barbershops_audit after insert or update or delete on public.barbershops
  for each row execute function private.audit_row_change();
create trigger memberships_audit after insert or update or delete on public.memberships
  for each row execute function private.audit_row_change();
create trigger professionals_audit after insert or update or delete on public.professionals
  for each row execute function private.audit_row_change();
create trigger invitations_audit after insert or update or delete on public.invitations
  for each row execute function private.audit_row_change('token_hash');
create trigger admin_users_audit after insert or update or delete on public.admin_users
  for each row execute function private.audit_row_change();
