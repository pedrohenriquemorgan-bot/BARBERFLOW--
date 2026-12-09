-- DRE por competência, sem confundir títulos com liquidações de caixa.
create or replace function public.financial_dre_summary(
  p_barbershop_id uuid, p_from date, p_to date
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_result jsonb;
begin
  if not private.has_barbershop_role(p_barbershop_id,'owner') then
    raise exception 'forbidden' using errcode='42501';
  end if;
  perform private.assert_operational(p_barbershop_id);
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > 3660 then
    raise exception 'invalid_period' using errcode='22023';
  end if;

  with
  appointment_income as (
    select coalesce(sum(case when t.type='income' then t.amount else 0 end),0) as income,
           coalesce(sum(case when t.type='refund' then t.amount else 0 end),0) as refunds
    from public.financial_transactions t
    join public.appointments a on a.id=t.appointment_id and a.barbershop_id=t.barbershop_id
    where t.barbershop_id=p_barbershop_id and t.status='paid'
      and (a.starts_at at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))::date >= p_from
      and (a.starts_at at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))::date < p_to
  ),
  legacy_expenses as (
    select coalesce(sum(e.amount),0) as total from public.expenses e
    where e.barbershop_id=p_barbershop_id and e.status='active'
      and e.expense_date>=p_from and e.expense_date<p_to
  ),
  new_income as (
    select coalesce(sum(r.amount),0) as total from public.financial_receivables r
    where r.barbershop_id=p_barbershop_id and r.status<>'cancelled'
      and r.competence_date>=p_from and r.competence_date<p_to
  ),
  new_expenses as (
    select coalesce(sum(p.amount),0) as total from public.financial_payables p
    where p.barbershop_id=p_barbershop_id and p.status<>'cancelled'
      and p.competence_date>=p_from and p.competence_date<p_to
  ),
  manual as (
    select
      coalesce(sum(case when m.direction='in' and m.movement_kind='income' then m.amount else 0 end),0) as income,
      coalesce(sum(case when m.direction='out' and m.movement_kind='refund' then m.amount else 0 end),0) as refunds,
      coalesce(sum(case when m.direction='out' and m.movement_kind='expense' then m.amount else 0 end),0) as expenses
    from public.financial_cash_movements m
    where m.barbershop_id=p_barbershop_id
      and (m.occurred_at at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))::date>=p_from
      and (m.occurred_at at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))::date<p_to
      and m.payable_id is null and m.receivable_id is null and m.transfer_group_id is null
  ),
  commission_cost as (
    select coalesce(sum(e.amount),0) as total
    from public.commission_entries e
    join public.appointments a on a.id=e.appointment_id and a.barbershop_id=e.barbershop_id
    where e.barbershop_id=p_barbershop_id
      and (a.starts_at at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))::date>=p_from
      and (a.starts_at at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))::date<p_to
  ),
  totals as (
    select
      appointment_income.income + new_income.total + manual.income as income_total,
      appointment_income.refunds + manual.refunds as refunds_total,
      legacy_expenses.total + new_expenses.total + manual.expenses as expenses_total,
      commission_cost.total as commissions_total
    from appointment_income,new_income,manual,legacy_expenses,new_expenses,commission_cost
  )
  select jsonb_build_object(
    'from',p_from,'to',p_to,
    'income_total',income_total,
    'refunds_total',refunds_total,
    'expenses_total',expenses_total,
    'commissions_total',commissions_total,
    'result',income_total-refunds_total-expenses_total-commissions_total
  ) into v_result from totals;
  return v_result;
end;
$$;
revoke all on function public.financial_dre_summary(uuid,date,date) from public,anon;
grant execute on function public.financial_dre_summary(uuid,date,date) to authenticated;


-- Fluxo de caixa realizado. Inclui recebimentos/pagamentos antigos e movimentos
-- do novo livro-caixa, sem contar títulos ainda não liquidados.
create or replace function public.financial_cashflow_summary(
  p_barbershop_id uuid, p_from date, p_to date
) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_result jsonb;
begin
  if not private.has_barbershop_role(p_barbershop_id,'owner') then
    raise exception 'forbidden' using errcode='42501';
  end if;
  perform private.assert_operational(p_barbershop_id);
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > 3660 then
    raise exception 'invalid_period' using errcode='22023';
  end if;

  with legacy as (
    select
      coalesce(sum(case when t.type='income' then t.amount else 0 end),0) as cash_in,
      coalesce(sum(case when t.type='refund' then t.amount else 0 end),0) as refunds
    from public.financial_transactions t
    where t.barbershop_id=p_barbershop_id and t.status='paid'
      and t.received_at >= (p_from::timestamp at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))
      and t.received_at < (p_to::timestamp at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))
  ),
  legacy_expenses as (
    select coalesce(sum(e.amount),0) as cash_out
    from public.expenses e where e.barbershop_id=p_barbershop_id
      and e.status='active' and e.expense_date>=p_from and e.expense_date<p_to
  ),
  ledger as (
    select
      coalesce(sum(case when m.direction='in' and m.movement_kind<>'transfer' then m.amount else 0 end),0) as cash_in,
      coalesce(sum(case when m.direction='out' and m.movement_kind<>'transfer' then m.amount else 0 end),0) as cash_out
    from public.financial_cash_movements m
    where m.barbershop_id=p_barbershop_id
      and m.occurred_at >= (p_from::timestamp at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))
      and m.occurred_at < (p_to::timestamp at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))
  )
  select jsonb_build_object(
    'from',p_from,'to',p_to,
    'cash_in',legacy.cash_in+ledger.cash_in,
    'refunds',legacy.refunds,
    'cash_out',legacy_expenses.cash_out+ledger.cash_out,
    'net_cashflow',legacy.cash_in+ledger.cash_in-legacy.refunds-legacy_expenses.cash_out-ledger.cash_out
  ) into v_result from legacy,legacy_expenses,ledger;
  return v_result;
end;
$$;
revoke all on function public.financial_cashflow_summary(uuid,date,date) from public,anon;
grant execute on function public.financial_cashflow_summary(uuid,date,date) to authenticated;
