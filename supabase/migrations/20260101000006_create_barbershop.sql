-- RPC pública (autenticada): cria barbearia + membership owner de forma atômica.
-- PROVISÓRIO: limite de barbearias por usuário (decisão de negócio PE-19 pendente).
-- Trial de 7 dias e configurações padrão serão adicionados nesta mesma função nas migrações de assinatura e catálogo.

create or replace function public.create_barbershop(
  p_name text,
  p_slug text,
  p_timezone text default 'America/Sao_Paulo'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  c_max_owned constant int := 3;  -- provisório
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'profile not found' using errcode = '23503';
  end if;
  if (select count(*) from public.memberships m
      where m.user_id = v_uid and m.role = 'owner') >= c_max_owned then
    raise exception 'barbershop_limit_reached';
  end if;

  begin
    insert into public.barbershops (owner_id, name, slug, timezone)
    values (v_uid, btrim(p_name), lower(btrim(p_slug)), coalesce(p_timezone, 'America/Sao_Paulo'))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'slug_unavailable' using errcode = '23505';
  end;

  insert into public.memberships (barbershop_id, user_id, role, status, joined_at)
  values (v_id, v_uid, 'owner', 'active', now());

  return v_id;
end;
$$;

revoke all on function public.create_barbershop(text, text, text) from public, anon;
grant execute on function public.create_barbershop(text, text, text) to authenticated;
