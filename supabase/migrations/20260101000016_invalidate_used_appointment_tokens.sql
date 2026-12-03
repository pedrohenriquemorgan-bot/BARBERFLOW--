-- Tokens utilizados não podem mais consultar, cancelar ou reagendar reservas.
-- A invalidação ocorre no mesmo momento em que used_at é preenchido.

create or replace function private.resolve_token(p_token text)
returns table (
  token_id uuid,
  resolved_barbershop_id uuid,
  resolved_appointment_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
    select t.id, t.barbershop_id, t.appointment_id
      from public.appointment_access_tokens t
     where t.token_hash = encode(
       sha256(convert_to(coalesce(p_token, ''), 'UTF8')),
       'hex'
     )
       and t.revoked_at is null
       and t.used_at is null
       and t.expires_at > now();

  if not found then
    raise exception 'invalid_token' using errcode = 'BF401';
  end if;
end;
$$;

revoke all on function private.resolve_token(text)
  from public, anon, authenticated;
