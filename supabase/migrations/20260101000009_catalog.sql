-- Catálogo e expediente: services, professional_services, working_hours, schedule_blocks, barbershop_settings.
-- Provisórios (decisões de negócio pendentes, registradas em docs/DECISIONS.md):
--   PE-08: só o proprietário edita working_hours; o barbeiro gerencia os próprios bloqueios/pausas/folgas.
--   PE-09: bloqueio sobre horário já ocupado é permitido e NÃO cancela agendamentos (disponibilidade o respeita).
--   weekday: 0 = domingo ... 6 = sábado. Intervalos não cruzam meia-noite (fim <= 24:00 do mesmo dia).
-- Escritas exigem assinatura operacional (bloqueio imediato após o teste/vencimento).

create extension if not exists btree_gist with schema extensions;

-- ---------- services ----------
create table public.services (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  description text check (description is null or char_length(description) <= 1000),
  default_price numeric(12,2) not null check (default_price >= 0),
  default_duration_minutes integer not null check (default_duration_minutes between 5 and 720),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint services_barbershop_id_key unique (barbershop_id, id)
);
alter table public.services enable row level security;
revoke all on table public.services from anon, authenticated;
create unique index services_name_key on public.services (barbershop_id, lower(name));
create trigger services_set_updated_at before update on public.services for each row execute function private.set_updated_at();

-- ---------- professional_services ----------
create table public.professional_services (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  professional_id uuid not null,
  service_id uuid not null,
  price numeric(12,2) not null check (price >= 0),
  duration_minutes integer not null check (duration_minutes between 5 and 720),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ps_professional_fk foreign key (barbershop_id, professional_id)
    references public.professionals (barbershop_id, id) on delete restrict,
  constraint ps_service_fk foreign key (barbershop_id, service_id)
    references public.services (barbershop_id, id) on delete restrict,
  constraint ps_professional_service_key unique (professional_id, service_id),
  constraint ps_barbershop_id_key unique (barbershop_id, id)
);
alter table public.professional_services enable row level security;
revoke all on table public.professional_services from anon, authenticated;
create index ps_service_idx on public.professional_services (service_id);
create trigger ps_set_updated_at before update on public.professional_services for each row execute function private.set_updated_at();

-- ---------- working_hours ----------
create table public.working_hours (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  professional_id uuid not null,
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wh_professional_fk foreign key (barbershop_id, professional_id)
    references public.professionals (barbershop_id, id) on delete restrict,
  constraint wh_order check (end_time > start_time),
  -- Vários intervalos por dia são permitidos, mas nunca sobrepostos (garantia no banco).
  constraint wh_no_overlap exclude using gist (
    professional_id with =,
    weekday with =,
    tsrange(date '2000-01-01' + start_time, date '2000-01-01' + end_time) with &&
  ) where (active)
);
alter table public.working_hours enable row level security;
revoke all on table public.working_hours from anon, authenticated;
create index wh_professional_weekday_idx on public.working_hours (professional_id, weekday);
create trigger wh_set_updated_at before update on public.working_hours for each row execute function private.set_updated_at();

-- ---------- schedule_blocks ----------
create table public.schedule_blocks (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  professional_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text check (reason is null or char_length(reason) <= 500),
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sb_professional_fk foreign key (barbershop_id, professional_id)
    references public.professionals (barbershop_id, id) on delete restrict,
  constraint sb_order check (ends_at > starts_at)
);
alter table public.schedule_blocks enable row level security;
revoke all on table public.schedule_blocks from anon, authenticated;
create index sb_professional_range_idx on public.schedule_blocks using gist (professional_id, tstzrange(starts_at, ends_at));
create trigger sb_set_updated_at before update on public.schedule_blocks for each row execute function private.set_updated_at();

-- ---------- barbershop_settings ----------
-- Limites mínimo/máximo são provisórios (protegem contra zerar a expiração de 10 min, por exemplo).
create table public.barbershop_settings (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete restrict,
  slot_interval_minutes integer not null default 15 check (slot_interval_minutes between 5 and 120),
  minimum_advance_minutes integer not null default 30 check (minimum_advance_minutes between 0 and 10080),
  maximum_advance_days integer not null default 30 check (maximum_advance_days between 1 and 365),
  pending_expiration_minutes integer not null default 10 check (pending_expiration_minutes between 5 and 60),
  customer_cancellation_hours integer not null default 12 check (customer_cancellation_hours between 0 and 168),
  buffer_minutes integer not null default 0 check (buffer_minutes between 0 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint settings_barbershop_key unique (barbershop_id)
);
alter table public.barbershop_settings enable row level security;
revoke all on table public.barbershop_settings from anon, authenticated;
create trigger settings_set_updated_at before update on public.barbershop_settings for each row execute function private.set_updated_at();

-- ---------- imutabilidade de chaves ----------
create or replace function private.catalog_keys_guard()
returns trigger language plpgsql set search_path = '' as $$
declare v_old jsonb := to_jsonb(old); v_new jsonb := to_jsonb(new); k text;
begin
  foreach k in array tg_argv loop
    if v_old -> k is distinct from v_new -> k then
      raise exception '% is immutable on %', k, tg_table_name;
    end if;
  end loop;
  return new;
end;
$$;
create trigger services_keys before update on public.services for each row execute function private.catalog_keys_guard('barbershop_id');
create trigger ps_keys before update on public.professional_services for each row execute function private.catalog_keys_guard('barbershop_id','professional_id','service_id');
create trigger wh_keys before update on public.working_hours for each row execute function private.catalog_keys_guard('barbershop_id','professional_id');
create trigger sb_keys before update on public.schedule_blocks for each row execute function private.catalog_keys_guard('barbershop_id','professional_id','created_by');
create trigger settings_keys before update on public.barbershop_settings for each row execute function private.catalog_keys_guard('barbershop_id');

-- ---------- auditoria ----------
create trigger services_audit after insert or update or delete on public.services for each row execute function private.audit_row_change();
create trigger ps_audit after insert or update or delete on public.professional_services for each row execute function private.audit_row_change();
create trigger wh_audit after insert or update or delete on public.working_hours for each row execute function private.audit_row_change();
create trigger sb_audit after insert or update or delete on public.schedule_blocks for each row execute function private.audit_row_change();
create trigger settings_audit after insert or update or delete on public.barbershop_settings for each row execute function private.audit_row_change();

-- ---------- RLS ----------
grant select on public.services to authenticated;
grant insert (barbershop_id, name, description, default_price, default_duration_minutes, active) on public.services to authenticated;
grant update (name, description, default_price, default_duration_minutes, active) on public.services to authenticated;
create policy services_select on public.services for select to authenticated using (private.is_active_member(barbershop_id));
create policy services_insert on public.services for insert to authenticated
  with check (private.has_barbershop_role(barbershop_id, 'owner') and private.is_subscription_operational(barbershop_id));
create policy services_update on public.services for update to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') and private.is_subscription_operational(barbershop_id))
  with check (private.has_barbershop_role(barbershop_id, 'owner'));

grant select on public.professional_services to authenticated;
grant insert (barbershop_id, professional_id, service_id, price, duration_minutes, active) on public.professional_services to authenticated;
grant update (price, duration_minutes, active) on public.professional_services to authenticated;
create policy ps_select on public.professional_services for select to authenticated using (private.is_active_member(barbershop_id));
create policy ps_insert on public.professional_services for insert to authenticated
  with check (private.has_barbershop_role(barbershop_id, 'owner') and private.is_subscription_operational(barbershop_id));
create policy ps_update on public.professional_services for update to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') and private.is_subscription_operational(barbershop_id))
  with check (private.has_barbershop_role(barbershop_id, 'owner'));

grant select on public.working_hours to authenticated;
grant insert (barbershop_id, professional_id, weekday, start_time, end_time, active) on public.working_hours to authenticated;
grant update (weekday, start_time, end_time, active) on public.working_hours to authenticated;
create policy wh_select on public.working_hours for select to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') or private.is_own_professional(barbershop_id, professional_id));
create policy wh_insert on public.working_hours for insert to authenticated
  with check (private.has_barbershop_role(barbershop_id, 'owner') and private.is_subscription_operational(barbershop_id));
create policy wh_update on public.working_hours for update to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') and private.is_subscription_operational(barbershop_id))
  with check (private.has_barbershop_role(barbershop_id, 'owner'));

grant select, delete on public.schedule_blocks to authenticated;
grant insert (barbershop_id, professional_id, starts_at, ends_at, reason, created_by) on public.schedule_blocks to authenticated;
grant update (starts_at, ends_at, reason) on public.schedule_blocks to authenticated;
create policy sb_select on public.schedule_blocks for select to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') or private.is_own_professional(barbershop_id, professional_id));
create policy sb_insert on public.schedule_blocks for insert to authenticated
  with check ((private.has_barbershop_role(barbershop_id, 'owner') or private.is_own_professional(barbershop_id, professional_id))
              and created_by = (select auth.uid()) and private.is_subscription_operational(barbershop_id));
create policy sb_update on public.schedule_blocks for update to authenticated
  using ((private.has_barbershop_role(barbershop_id, 'owner') or private.is_own_professional(barbershop_id, professional_id))
         and private.is_subscription_operational(barbershop_id))
  with check (private.has_barbershop_role(barbershop_id, 'owner') or private.is_own_professional(barbershop_id, professional_id));
create policy sb_delete on public.schedule_blocks for delete to authenticated
  using ((private.has_barbershop_role(barbershop_id, 'owner') or private.is_own_professional(barbershop_id, professional_id))
         and private.is_subscription_operational(barbershop_id));

grant select on public.barbershop_settings to authenticated;
grant update (slot_interval_minutes, minimum_advance_minutes, maximum_advance_days, pending_expiration_minutes,
              customer_cancellation_hours, buffer_minutes) on public.barbershop_settings to authenticated;
create policy settings_select on public.barbershop_settings for select to authenticated using (private.is_active_member(barbershop_id));
create policy settings_update on public.barbershop_settings for update to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') and private.is_subscription_operational(barbershop_id))
  with check (private.has_barbershop_role(barbershop_id, 'owner'));

-- ---------- create_barbershop passa a criar as configurações ----------
create or replace function public.create_barbershop(p_name text, p_slug text, p_timezone text default 'America/Sao_Paulo')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  c_max_owned constant int := 3;  -- provisório (PE-19)
begin
  if v_uid is null then raise exception 'authentication required' using errcode = '28000'; end if;
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'profile not found' using errcode = '23503';
  end if;
  if (select count(*) from public.memberships m where m.user_id = v_uid and m.role = 'owner') >= c_max_owned then
    raise exception 'barbershop_limit_reached';
  end if;
  begin
    insert into public.barbershops (owner_id, name, slug, timezone)
    values (v_uid, btrim(p_name), lower(btrim(p_slug)), coalesce(p_timezone, 'America/Sao_Paulo'))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'slug_unavailable' using errcode = '23505';
  end;
  insert into public.memberships (barbershop_id, user_id, role, status, joined_at) values (v_id, v_uid, 'owner', 'active', now());
  insert into public.barbershop_settings (barbershop_id) values (v_id);
  perform private.start_barbershop_trial(v_id);
  return v_id;
end;
$$;
revoke all on function public.create_barbershop(text, text, text) from public, anon;
grant execute on function public.create_barbershop(text, text, text) to authenticated;
