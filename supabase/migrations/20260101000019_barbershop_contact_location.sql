-- Perfil comercial completo da barbearia: endereço estruturado, telefone e Instagram.
-- Esta migration só altera o banco quando aplicada explicitamente.

alter table public.barbershops
  add column postal_code text,
  add column street text,
  add column street_number text,
  add column address_complement text,
  add column neighborhood text,
  add column city text,
  add column state text,
  add column latitude double precision,
  add column longitude double precision,
  add column instagram_url text;

alter table public.barbershops
  add constraint barbershops_contact_profile_check check (
    phone is not null
    and phone ~ '^[+][1-9][0-9]{7,14}$'
    and postal_code is not null and postal_code ~ '^[0-9]{8}$'
    and street is not null and char_length(btrim(street)) between 2 and 180
    and street_number is not null and char_length(btrim(street_number)) between 1 and 30
    and (address_complement is null or char_length(address_complement) <= 100)
    and neighborhood is not null and char_length(btrim(neighborhood)) between 2 and 100
    and city is not null and char_length(btrim(city)) between 2 and 100
    and state is not null and state ~ '^[A-Z]{2}$'
    and (instagram_url is null or instagram_url ~ '^https://(www[.])?instagram[.]com/[A-Za-z0-9._]+/?$')
  ) not valid,
  add constraint barbershops_coordinates_pair_check check (
    (latitude is null and longitude is null)
    or (
      latitude is not null and longitude is not null
      and latitude between -90 and 90
      and longitude between -180 and 180
    )
  ) not valid;

-- O acesso continua sujeito às policies RLS já existentes.
grant update (
  name, description, phone, email, address, postal_code, street, street_number,
  address_complement, neighborhood, city, state, latitude, longitude, instagram_url,
  logo_url, cover_url
) on public.barbershops to authenticated;

-- Atualiza a RPC de criação para exigir telefone e endereço comercial.
drop function public.create_barbershop(text, text, text);

create function public.create_barbershop(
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
  v_phone text := p_phone;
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

  if v_phone !~ '^[+][1-9][0-9]{7,14}$'
     or v_postal !~ '^[0-9]{8}$'
     or char_length(btrim(coalesce(p_street, ''))) not between 2 and 180
     or char_length(btrim(coalesce(p_street_number, ''))) not between 1 and 30
     or char_length(coalesce(p_address_complement, '')) > 100
     or char_length(btrim(coalesce(p_neighborhood, ''))) not between 2 and 100
     or char_length(btrim(coalesce(p_city, ''))) not between 2 and 100
     or v_state !~ '^[A-Z]{2}$'
     or (
       v_instagram is not null
       and v_instagram !~ '^https://(www[.])?instagram[.]com/[A-Za-z0-9._]+/?\Z'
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

  -- O fluxo de trial será removido na migration específica de cobrança.
  perform private.start_barbershop_trial(v_id);

  return v_id;
end;
$$;

revoke all on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- Mantém o contrato JSON existente e acrescenta os campos do perfil comercial.
create or replace function public.get_public_barbershop(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_b public.barbershops%rowtype;
begin
  select * into v_b
  from public.barbershops
  where slug = lower(btrim(p_slug)) and status = 'active';

  if not found or not private.is_subscription_operational(v_b.id) then
    return null;
  end if;

  return jsonb_build_object(
    'barbershop', jsonb_build_object(
      'id', v_b.id,
      'name', v_b.name,
      'slug', v_b.slug,
      'description', v_b.description,
      'phone', v_b.phone,
      'address', v_b.address,
      'instagram_url', v_b.instagram_url,
      'postal_code', v_b.postal_code,
      'street', v_b.street,
      'street_number', v_b.street_number,
      'address_complement', v_b.address_complement,
      'neighborhood', v_b.neighborhood,
      'city', v_b.city,
      'state', v_b.state,
      'latitude', v_b.latitude,
      'longitude', v_b.longitude,
      'logo_url', v_b.logo_url,
      'cover_url', v_b.cover_url,
      'timezone', v_b.timezone
    ),
    'professionals', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'display_name', p.display_name,
          'bio', p.bio,
          'avatar_url', p.avatar_url,
          'services', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'service_id', ps.service_id,
                'name', sv.name,
                'description', sv.description,
                'price', ps.price,
                'duration_minutes', ps.duration_minutes
              ) order by sv.name
            ), '[]'::jsonb)
            from public.professional_services ps
            join public.services sv
              on sv.barbershop_id = ps.barbershop_id
             and sv.id = ps.service_id
            where ps.barbershop_id = p.barbershop_id
              and ps.professional_id = p.id
              and ps.active
              and sv.active
          )
        ) order by p.display_name
      )
      from public.professionals p
      join public.memberships m
        on m.barbershop_id = p.barbershop_id
       and m.id = p.membership_id
      where p.barbershop_id = v_b.id
        and p.active
        and m.status = 'active'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_barbershop(text) from public, anon, authenticated;
grant execute on function public.get_public_barbershop(text) to service_role;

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

  -- O fluxo de trial será removido na migration específica de cobrança.
  perform private.start_barbershop_trial(v_id);

  return v_id;
end;
$$;

revoke all on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- Mantém o contrato JSON existente e acrescenta os campos do perfil comercial.
create or replace function public.get_public_barbershop(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_b public.barbershops%rowtype;
begin
  select * into v_b
  from public.barbershops
  where slug = lower(btrim(p_slug)) and status = 'active';

  if not found or not private.is_subscription_operational(v_b.id) then
    return null;
  end if;

  return jsonb_build_object(
    'barbershop', jsonb_build_object(
      'id', v_b.id,
      'name', v_b.name,
      'slug', v_b.slug,
      'description', v_b.description,
      'phone', v_b.phone,
      'address', v_b.address,
      'instagram_url', v_b.instagram_url,
      'postal_code', v_b.postal_code,
      'street', v_b.street,
      'street_number', v_b.street_number,
      'address_complement', v_b.address_complement,
      'neighborhood', v_b.neighborhood,
      'city', v_b.city,
      'state', v_b.state,
      'latitude', v_b.latitude,
      'longitude', v_b.longitude,
      'logo_url', v_b.logo_url,
      'cover_url', v_b.cover_url,
      'timezone', v_b.timezone
    ),
    'professionals', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'display_name', p.display_name,
          'bio', p.bio,
          'avatar_url', p.avatar_url,
          'services', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'service_id', ps.service_id,
                'name', sv.name,
                'description', sv.description,
                'price', ps.price,
                'duration_minutes', ps.duration_minutes
              ) order by sv.name
            ), '[]'::jsonb)
            from public.professional_services ps
            join public.services sv
              on sv.barbershop_id = ps.barbershop_id
             and sv.id = ps.service_id
            where ps.barbershop_id = p.barbershop_id
              and ps.professional_id = p.id
              and ps.active
              and sv.active
          )
        ) order by p.display_name
      )
      from public.professionals p
      join public.memberships m
        on m.barbershop_id = p.barbershop_id
       and m.id = p.membership_id
      where p.barbershop_id = v_b.id
        and p.active
        and m.status = 'active'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_barbershop(text) from public, anon, authenticated;
grant execute on function public.get_public_barbershop(text) to service_role;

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

  -- O fluxo de trial será removido na migration específica de cobrança.
  perform private.start_barbershop_trial(v_id);

  return v_id;
end;
$$;

revoke all on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- Mantém o contrato JSON existente e acrescenta os campos do perfil comercial.
create or replace function public.get_public_barbershop(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_b public.barbershops%rowtype;
begin
  select * into v_b
  from public.barbershops
  where slug = lower(btrim(p_slug)) and status = 'active';

  if not found or not private.is_subscription_operational(v_b.id) then
    return null;
  end if;

  return jsonb_build_object(
    'barbershop', jsonb_build_object(
      'id', v_b.id,
      'name', v_b.name,
      'slug', v_b.slug,
      'description', v_b.description,
      'phone', v_b.phone,
      'address', v_b.address,
      'instagram_url', v_b.instagram_url,
      'postal_code', v_b.postal_code,
      'street', v_b.street,
      'street_number', v_b.street_number,
      'address_complement', v_b.address_complement,
      'neighborhood', v_b.neighborhood,
      'city', v_b.city,
      'state', v_b.state,
      'latitude', v_b.latitude,
      'longitude', v_b.longitude,
      'logo_url', v_b.logo_url,
      'cover_url', v_b.cover_url,
      'timezone', v_b.timezone
    ),
    'professionals', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'display_name', p.display_name,
          'bio', p.bio,
          'avatar_url', p.avatar_url,
          'services', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'service_id', ps.service_id,
                'name', sv.name,
                'description', sv.description,
                'price', ps.price,
                'duration_minutes', ps.duration_minutes
              ) order by sv.name
            ), '[]'::jsonb)
            from public.professional_services ps
            join public.services sv
              on sv.barbershop_id = ps.barbershop_id
             and sv.id = ps.service_id
            where ps.barbershop_id = p.barbershop_id
              and ps.professional_id = p.id
              and ps.active
              and sv.active
          )
        ) order by p.display_name
      )
      from public.professionals p
      join public.memberships m
        on m.barbershop_id = p.barbershop_id
       and m.id = p.membership_id
      where p.barbershop_id = v_b.id
        and p.active
        and m.status = 'active'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_barbershop(text) from public, anon, authenticated;
grant execute on function public.get_public_barbershop(text) to service_role;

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

  -- O fluxo de trial será removido na migration específica de cobrança.
  perform private.start_barbershop_trial(v_id);

  return v_id;
end;
$$;

revoke all on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- Mantém o contrato JSON existente e acrescenta os campos do perfil comercial.
create or replace function public.get_public_barbershop(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_b public.barbershops%rowtype;
begin
  select * into v_b
  from public.barbershops
  where slug = lower(btrim(p_slug)) and status = 'active';

  if not found or not private.is_subscription_operational(v_b.id) then
    return null;
  end if;

  return jsonb_build_object(
    'barbershop', jsonb_build_object(
      'id', v_b.id,
      'name', v_b.name,
      'slug', v_b.slug,
      'description', v_b.description,
      'phone', v_b.phone,
      'address', v_b.address,
      'instagram_url', v_b.instagram_url,
      'postal_code', v_b.postal_code,
      'street', v_b.street,
      'street_number', v_b.street_number,
      'address_complement', v_b.address_complement,
      'neighborhood', v_b.neighborhood,
      'city', v_b.city,
      'state', v_b.state,
      'latitude', v_b.latitude,
      'longitude', v_b.longitude,
      'logo_url', v_b.logo_url,
      'cover_url', v_b.cover_url,
      'timezone', v_b.timezone
    ),
    'professionals', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'display_name', p.display_name,
          'bio', p.bio,
          'avatar_url', p.avatar_url,
          'services', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'service_id', ps.service_id,
                'name', sv.name,
                'description', sv.description,
                'price', ps.price,
                'duration_minutes', ps.duration_minutes
              ) order by sv.name
            ), '[]'::jsonb)
            from public.professional_services ps
            join public.services sv
              on sv.barbershop_id = ps.barbershop_id
             and sv.id = ps.service_id
            where ps.barbershop_id = p.barbershop_id
              and ps.professional_id = p.id
              and ps.active
              and sv.active
          )
        ) order by p.display_name
      )
      from public.professionals p
      join public.memberships m
        on m.barbershop_id = p.barbershop_id
       and m.id = p.membership_id
      where p.barbershop_id = v_b.id
        and p.active
        and m.status = 'active'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_barbershop(text) from public, anon, authenticated;
grant execute on function public.get_public_barbershop(text) to service_role;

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

  -- O fluxo de trial será removido na migration específica de cobrança.
  perform private.start_barbershop_trial(v_id);

  return v_id;
end;
$$;

revoke all on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- Mantém o contrato JSON existente e acrescenta os campos do perfil comercial.
create or replace function public.get_public_barbershop(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_b public.barbershops%rowtype;
begin
  select * into v_b
  from public.barbershops
  where slug = lower(btrim(p_slug)) and status = 'active';

  if not found or not private.is_subscription_operational(v_b.id) then
    return null;
  end if;

  return jsonb_build_object(
    'barbershop', jsonb_build_object(
      'id', v_b.id,
      'name', v_b.name,
      'slug', v_b.slug,
      'description', v_b.description,
      'phone', v_b.phone,
      'address', v_b.address,
      'instagram_url', v_b.instagram_url,
      'postal_code', v_b.postal_code,
      'street', v_b.street,
      'street_number', v_b.street_number,
      'address_complement', v_b.address_complement,
      'neighborhood', v_b.neighborhood,
      'city', v_b.city,
      'state', v_b.state,
      'latitude', v_b.latitude,
      'longitude', v_b.longitude,
      'logo_url', v_b.logo_url,
      'cover_url', v_b.cover_url,
      'timezone', v_b.timezone
    ),
    'professionals', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'display_name', p.display_name,
          'bio', p.bio,
          'avatar_url', p.avatar_url,
          'services', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'service_id', ps.service_id,
                'name', sv.name,
                'description', sv.description,
                'price', ps.price,
                'duration_minutes', ps.duration_minutes
              ) order by sv.name
            ), '[]'::jsonb)
            from public.professional_services ps
            join public.services sv
              on sv.barbershop_id = ps.barbershop_id
             and sv.id = ps.service_id
            where ps.barbershop_id = p.barbershop_id
              and ps.professional_id = p.id
              and ps.active
              and sv.active
          )
        ) order by p.display_name
      )
      from public.professionals p
      join public.memberships m
        on m.barbershop_id = p.barbershop_id
       and m.id = p.membership_id
      where p.barbershop_id = v_b.id
        and p.active
        and m.status = 'active'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_barbershop(text) from public, anon, authenticated;
grant execute on function public.get_public_barbershop(text) to service_role;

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

  -- O fluxo de trial será removido na migration específica de cobrança.
  perform private.start_barbershop_trial(v_id);

  return v_id;
end;
$$;

revoke all on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- Mantém o contrato JSON existente e acrescenta os campos do perfil comercial.
create or replace function public.get_public_barbershop(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_b public.barbershops%rowtype;
begin
  select * into v_b
  from public.barbershops
  where slug = lower(btrim(p_slug)) and status = 'active';

  if not found or not private.is_subscription_operational(v_b.id) then
    return null;
  end if;

  return jsonb_build_object(
    'barbershop', jsonb_build_object(
      'id', v_b.id,
      'name', v_b.name,
      'slug', v_b.slug,
      'description', v_b.description,
      'phone', v_b.phone,
      'address', v_b.address,
      'instagram_url', v_b.instagram_url,
      'postal_code', v_b.postal_code,
      'street', v_b.street,
      'street_number', v_b.street_number,
      'address_complement', v_b.address_complement,
      'neighborhood', v_b.neighborhood,
      'city', v_b.city,
      'state', v_b.state,
      'latitude', v_b.latitude,
      'longitude', v_b.longitude,
      'logo_url', v_b.logo_url,
      'cover_url', v_b.cover_url,
      'timezone', v_b.timezone
    ),
    'professionals', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'display_name', p.display_name,
          'bio', p.bio,
          'avatar_url', p.avatar_url,
          'services', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'service_id', ps.service_id,
                'name', sv.name,
                'description', sv.description,
                'price', ps.price,
                'duration_minutes', ps.duration_minutes
              ) order by sv.name
            ), '[]'::jsonb)
            from public.professional_services ps
            join public.services sv
              on sv.barbershop_id = ps.barbershop_id
             and sv.id = ps.service_id
            where ps.barbershop_id = p.barbershop_id
              and ps.professional_id = p.id
              and ps.active
              and sv.active
          )
        ) order by p.display_name
      )
      from public.professionals p
      join public.memberships m
        on m.barbershop_id = p.barbershop_id
       and m.id = p.membership_id
      where p.barbershop_id = v_b.id
        and p.active
        and m.status = 'active'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_barbershop(text) from public, anon, authenticated;
grant execute on function public.get_public_barbershop(text) to service_role;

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

  -- O fluxo de trial será removido na migration específica de cobrança.
  perform private.start_barbershop_trial(v_id);

  return v_id;
end;
$$;

revoke all on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- Mantém o contrato JSON existente e acrescenta os campos do perfil comercial.
create or replace function public.get_public_barbershop(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_b public.barbershops%rowtype;
begin
  select * into v_b
  from public.barbershops
  where slug = lower(btrim(p_slug)) and status = 'active';

  if not found or not private.is_subscription_operational(v_b.id) then
    return null;
  end if;

  return jsonb_build_object(
    'barbershop', jsonb_build_object(
      'id', v_b.id,
      'name', v_b.name,
      'slug', v_b.slug,
      'description', v_b.description,
      'phone', v_b.phone,
      'address', v_b.address,
      'instagram_url', v_b.instagram_url,
      'postal_code', v_b.postal_code,
      'street', v_b.street,
      'street_number', v_b.street_number,
      'address_complement', v_b.address_complement,
      'neighborhood', v_b.neighborhood,
      'city', v_b.city,
      'state', v_b.state,
      'latitude', v_b.latitude,
      'longitude', v_b.longitude,
      'logo_url', v_b.logo_url,
      'cover_url', v_b.cover_url,
      'timezone', v_b.timezone
    ),
    'professionals', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'display_name', p.display_name,
          'bio', p.bio,
          'avatar_url', p.avatar_url,
          'services', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'service_id', ps.service_id,
                'name', sv.name,
                'description', sv.description,
                'price', ps.price,
                'duration_minutes', ps.duration_minutes
              ) order by sv.name
            ), '[]'::jsonb)
            from public.professional_services ps
            join public.services sv
              on sv.barbershop_id = ps.barbershop_id
             and sv.id = ps.service_id
            where ps.barbershop_id = p.barbershop_id
              and ps.professional_id = p.id
              and ps.active
              and sv.active
          )
        ) order by p.display_name
      )
      from public.professionals p
      join public.memberships m
        on m.barbershop_id = p.barbershop_id
       and m.id = p.membership_id
      where p.barbershop_id = v_b.id
        and p.active
        and m.status = 'active'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_barbershop(text) from public, anon, authenticated;
grant execute on function public.get_public_barbershop(text) to service_role;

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

  -- O fluxo de trial será removido na migration específica de cobrança.
  perform private.start_barbershop_trial(v_id);

  return v_id;
end;
$$;

revoke all on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function public.create_barbershop(text, text, text, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- Mantém o contrato JSON existente e acrescenta os campos do perfil comercial.
create or replace function public.get_public_barbershop(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_b public.barbershops%rowtype;
begin
  select * into v_b
  from public.barbershops
  where slug = lower(btrim(p_slug)) and status = 'active';

  if not found or not private.is_subscription_operational(v_b.id) then
    return null;
  end if;

  return jsonb_build_object(
    'barbershop', jsonb_build_object(
      'id', v_b.id,
      'name', v_b.name,
      'slug', v_b.slug,
      'description', v_b.description,
      'phone', v_b.phone,
      'address', v_b.address,
      'instagram_url', v_b.instagram_url,
      'postal_code', v_b.postal_code,
      'street', v_b.street,
      'street_number', v_b.street_number,
      'address_complement', v_b.address_complement,
      'neighborhood', v_b.neighborhood,
      'city', v_b.city,
      'state', v_b.state,
      'latitude', v_b.latitude,
      'longitude', v_b.longitude,
      'logo_url', v_b.logo_url,
      'cover_url', v_b.cover_url,
      'timezone', v_b.timezone
    ),
    'professionals', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', p.id,
          'display_name', p.display_name,
          'bio', p.bio,
          'avatar_url', p.avatar_url,
          'services', (
            select coalesce(jsonb_agg(
              jsonb_build_object(
                'service_id', ps.service_id,
                'name', sv.name,
                'description', sv.description,
                'price', ps.price,
                'duration_minutes', ps.duration_minutes
              ) order by sv.name
            ), '[]'::jsonb)
            from public.professional_services ps
            join public.services sv
              on sv.barbershop_id = ps.barbershop_id
             and sv.id = ps.service_id
            where ps.barbershop_id = p.barbershop_id
              and ps.professional_id = p.id
              and ps.active
              and sv.active
          )
        ) order by p.display_name
      )
      from public.professionals p
      join public.memberships m
        on m.barbershop_id = p.barbershop_id
       and m.id = p.membership_id
      where p.barbershop_id = v_b.id
        and p.active
        and m.status = 'active'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_barbershop(text) from public, anon, authenticated;
grant execute on function public.get_public_barbershop(text) to service_role;
