-- Privilégios mínimos + policies RLS das tabelas de identidade.
-- Escritas sensíveis (criar barbearia, memberships, convites) só por funções SECURITY DEFINER.

revoke all on table public.profiles, public.barbershops, public.memberships,
  public.professionals, public.invitations from anon, authenticated;

-- profiles: lê e edita apenas o próprio (colunas limitadas; e-mail vem do Auth).
grant select on public.profiles to authenticated;
grant update (full_name, phone, avatar_url) on public.profiles to authenticated;
create policy profiles_select_own on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- barbershops: membros ativos leem; proprietário edita campos de cadastro (não slug/status/owner/timezone).
grant select on public.barbershops to authenticated;
grant update (name, description, phone, email, address, logo_url, cover_url) on public.barbershops to authenticated;
create policy barbershops_select_member on public.barbershops for select to authenticated
  using (private.is_active_member(id) or private.is_platform_admin('super_admin'));
create policy barbershops_update_owner on public.barbershops for update to authenticated
  using (private.has_barbershop_role(id, 'owner'))
  with check (private.has_barbershop_role(id, 'owner'));

-- memberships: somente leitura. Próprio vínculo, ou todos da barbearia para o proprietário.
grant select on public.memberships to authenticated;
create policy memberships_select on public.memberships for select to authenticated
  using (user_id = (select auth.uid())
         or private.has_barbershop_role(barbershop_id, 'owner')
         or private.is_platform_admin('super_admin'));

-- professionals: membros ativos leem; proprietário edita todos; barbeiro edita o próprio perfil.
grant select on public.professionals to authenticated;
grant update (display_name, bio, avatar_url, active) on public.professionals to authenticated;
create policy professionals_select on public.professionals for select to authenticated
  using (private.is_active_member(barbershop_id) or private.is_platform_admin('super_admin'));
create policy professionals_update on public.professionals for update to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') or private.is_own_professional(barbershop_id, id))
  with check (private.has_barbershop_role(barbershop_id, 'owner') or private.is_own_professional(barbershop_id, id));

-- Somente o proprietário altera `active` (RLS não distingue coluna por papel).
create or replace function private.professionals_active_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.active is distinct from old.active
     and (select auth.uid()) is not null
     and not private.has_barbershop_role(old.barbershop_id, 'owner') then
    raise exception 'only the owner can change professional active status' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger professionals_active_guard before update on public.professionals
  for each row execute function private.professionals_active_guard();

-- invitations: só o proprietário lê, sem a coluna token_hash.
grant select (id, barbershop_id, email, role, status, invited_by, accepted_by, expires_at, accepted_at, created_at)
  on public.invitations to authenticated;
create policy invitations_select_owner on public.invitations for select to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner'));

-- audit_logs: leitura só super_admin (matriz do suporte e visão do proprietário: PENDENTES).
grant select on public.audit_logs to authenticated;
create policy audit_logs_select_super_admin on public.audit_logs for select to authenticated
  using (private.is_platform_admin('super_admin'));
