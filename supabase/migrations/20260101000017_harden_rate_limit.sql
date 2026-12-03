-- Reforça a validação e a limpeza da tabela de rate limit.

create index if not exists rate_limit_hits_window_start_idx
  on public.rate_limit_hits (window_start);

create or replace function public.hit_rate_limit(
  p_key text,
  p_window_seconds integer,
  p_max integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_start timestamptz;
  v_hits integer;
begin
  -- Validação dos parâmetros.
  if p_key is null
     or btrim(p_key) = ''
     or length(p_key) > 200 then
    raise exception 'invalid_rate_limit_key';
  end if;

  if p_window_seconds is null
     or p_window_seconds < 1
     or p_window_seconds > 86400 then
    raise exception 'invalid_rate_limit_window';
  end if;

  if p_max is null or p_max < 1 or p_max > 100000 then
    raise exception 'invalid_rate_limit_max';
  end if;

  v_start := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds)
    * p_window_seconds
  );

  -- Contagem atômica, inclusive com requisições simultâneas.
  insert into public.rate_limit_hits (key, window_start, hits)
  values (p_key, v_start, 1)
  on conflict (key, window_start)
  do update set hits = public.rate_limit_hits.hits + 1
  returning hits into v_hits;

  -- Limpeza eventual e limitada a 500 registros por execução.
  if random() < 0.01 then
    delete from public.rate_limit_hits
    where ctid in (
      select ctid
      from public.rate_limit_hits
      where window_start < now() - interval '1 day'
      order by window_start
      limit 500
    );
  end if;

  return v_hits <= p_max;
end;
$$;

revoke all on function public.hit_rate_limit(text, integer, integer)
  from public, anon, authenticated;

grant execute on function public.hit_rate_limit(text, integer, integer)
  to service_role;
