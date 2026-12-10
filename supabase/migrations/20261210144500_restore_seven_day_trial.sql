-- Restabelece o teste gratuito de 7 dias aprovado para a entrada comercial do BarberFlow.
-- A alteração é aditiva: preserva assinaturas e históricos já existentes.

create or replace function public.create_barbershop(
  p_name text,
  p_slug text,
  p_phone text,
  p_postal_code text,
  p_street text,
  p_street_number text,
  p_address_complement text,
  p_neighborhood text,
  p_city text,
  p_state text,
  p_instagram_url text,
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
  v_postal text := regexp_replace(coalesce(p_postal_code, ''), '[^0-9]', '', 'g');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  v_state text := upper(btrim(coalesce(p_state, '')));
  v_address text;
  v_instagram text := nullif(btrim(coalesce(p_instagram_url, '')), '');
  c_max_owned constant int := 3;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;

  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'profile not found' using errcode = '23503';
  end if;

  if (
    select count(*) from public.memberships m
    where m.user_id = v_uid and m.role = 'owner'
  ) >= c_max_owned then
    raise exception 'barbershop_limit_reached';
  end if;

  if v_phone !~ '^[+]55[1-9][0-9]{9,10}$' then
    if v_phone ~ '^55[1-9][0-9]{9,10}$' then
      v_phone := '+' || v_phone;
    elsif v_phone ~ '^[1-9][0-9]{9,10}$' then
      v_phone := '+55' || v_phone;
    end if;
  end if;

  if v_phone !~ '^[+]55[1-9][0-9]{9,10}$'
     or v_postal !~ '^[0-9]{8}$'
     or char_length(btrim(coalesce(p_street, ''))) not between 2 and 180
     or char_length(btrim(coalesce(p_street_number, ''))) not between 1 and 30
     or char_length(coalesce(p_address_complement, '')) > 100
     or char_length(btrim(coalesce(p_neighborhood, ''))) not between 2 and 100
     or char_length(btrim(coalesce(p_city, ''))) not between 2 and 100
     or v_state !~ '^[A-Z]{2}$'
     or (
       v_instagram is not null
       and v_instagram !~* '^https://(www[.])?instagram[.]com/[A-Za-z0-9._]+/?$'
     ) then
    raise exception 'invalid_barbershop_contact_profile' using errcode = '23514';
  end if;

  v_address := concat_ws(', ',
    concat_ws(', ', btrim(p_street), btrim(p_street_number)),
    nullif(btrim(coalesce(p_address_complement, '')), ''),
    btrim(p_neighborhood),
    concat_ws(' - ', btrim(p_city), v_state),
    v_postal
  );

  if char_length(v_address) > 500 then
    raise exception 'invalid_barbershop_contact_profile' using errcode = '23514';
  end if;

  begin
    insert into public.barbershops (
      owner_id, name, slug, phone, address, postal_code, street, street_number,
      address_complement, neighborhood, city, state, instagram_url, timezone
    ) values (
      v_uid, btrim(p_name), lower(btrim(p_slug)), v_phone, v_address, v_postal,
      btrim(p_street), btrim(p_street_number),
      nullif(btrim(coalesce(p_address_complement, '')), ''),
      btrim(p_neighborhood), btrim(p_city), v_state, v_instagram,
      coalesce(p_timezone, 'America/Sao_Paulo')
    )
    returning id into v_id;
  exception when unique_violation then
    raise exception 'slug_unavailable' using errcode = '23505';
  end;

  insert into public.memberships (barbershop_id, user_id, role, status, joined_at)
  values (v_id, v_uid, 'owner', 'active', now());

  insert into public.barbershop_settings (barbershop_id) values (v_id);

  insert into public.payment_methods (barbershop_id, name)
  values (v_id, 'Pix'), (v_id, 'Dinheiro'), (v_id, 'Débito'), (v_id, 'Crédito');

  -- A assinatura de trial nasce na mesma transação do cadastro da barbearia.
  perform private.start_barbershop_trial(v_id);

  return v_id;
end;
$$;

revoke all on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- Corrige barbearias ativas criadas durante o intervalo em que o trial automático
-- estava desativado. Não concede um novo trial a quem já possui qualquer histórico
-- de assinatura, inclusive assinaturas canceladas.
insert into public.subscriptions (barbershop_id, status, trial_started_at, trial_ends_at)
select b.id, 'trialing', now(), now() + interval '168 hours'
from public.barbershops b
where b.status = 'active'
  and not exists (
    select 1
    from public.subscriptions s
    where s.barbershop_id = b.id
  );
