-- Public marketplace discovery. No direct anon table access is granted.
alter table public.barbershops
  add column if not exists public_enabled boolean not null default true;

create index if not exists barbershops_public_enabled_city_idx
  on public.barbershops (public_enabled, city, state)
  where public_enabled and status = 'active';

create or replace function public.discover_public_barbershops(
  p_query text default '',
  p_limit integer default 40
)
returns table (
  id uuid,
  name text,
  slug text,
  description text,
  address text,
  phone text,
  instagram_url text,
  city text,
  state text,
  logo_url text,
  cover_url text
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.name, b.slug, b.description, b.address, b.phone,
         b.instagram_url, b.city, b.state, b.logo_url, b.cover_url
  from public.barbershops b
  where b.status = 'active'
    and b.public_enabled
    and private.is_subscription_operational(b.id)
    and (
      nullif(btrim(coalesce(p_query, '')), '') is null
      or b.name ilike '%' || btrim(p_query) || '%'
      or coalesce(b.city, '') ilike '%' || btrim(p_query) || '%'
      or coalesce(b.state, '') ilike '%' || btrim(p_query) || '%'
      or coalesce(b.address, '') ilike '%' || btrim(p_query) || '%'
    )
  order by b.name
  limit greatest(1, least(coalesce(p_limit, 40), 50));
$$;

revoke all on function public.discover_public_barbershops(text, integer) from public, anon, authenticated;
grant execute on function public.discover_public_barbershops(text, integer) to service_role;
