-- Restrict legacy expense registration to the barbershop owner.
-- The current UI already hides the finance area from barbers, but RPC authorization
-- must enforce the same rule independently of the client.

create or replace function public.register_expense(
  p_barbershop_id uuid,
  p_category text,
  p_amount numeric,
  p_expense_date date,
  p_description text default null,
  p_method_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.has_barbershop_role(p_barbershop_id, 'owner') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform private.assert_operational(p_barbershop_id);

  insert into public.expenses (
    barbershop_id, category, amount, expense_date,
    description, payment_method_id, created_by
  )
  values (
    p_barbershop_id,
    btrim(p_category),
    round(p_amount, 2),
    p_expense_date,
    nullif(btrim(p_description), ''),
    p_method_id,
    (select auth.uid())
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.register_expense(uuid, text, numeric, date, text, uuid)
  from public, anon;
grant execute on function public.register_expense(uuid, text, numeric, date, text, uuid)
  to authenticated;

comment on function public.register_expense(uuid, text, numeric, date, text, uuid)
  is 'Registra despesa somente pelo proprietário ativo da barbearia; barbeiros consultam, mas não lançam despesas.';
