-- Agregados financeiros executados no banco, sem truncar saldos no limite REST.
create or replace function public.financial_dashboard_summary(p_barbershop_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_result jsonb;
begin
  if not private.has_barbershop_role(p_barbershop_id,'owner') then
    raise exception 'forbidden' using errcode='42501';
  end if;
  perform private.assert_operational(p_barbershop_id);

  select jsonb_build_object(
    'cash_in', coalesce((
      select sum(m.amount) from public.financial_cash_movements m
      where m.barbershop_id=p_barbershop_id and m.direction='in' and m.movement_kind<>'transfer'
    ),0),
    'cash_out', coalesce((
      select sum(m.amount) from public.financial_cash_movements m
      where m.barbershop_id=p_barbershop_id and m.direction='out' and m.movement_kind<>'transfer'
    ),0),
    'total_balance', coalesce((
      select sum(a.opening_balance + coalesce(movements.balance_delta,0))
      from public.financial_accounts a
      left join lateral (
        select sum(case when m.direction='in' then m.amount else -m.amount end) as balance_delta
        from public.financial_cash_movements m
        where m.barbershop_id=a.barbershop_id and m.account_id=a.id
          and m.occurred_at::date >= a.opening_balance_date
      ) movements on true
      where a.barbershop_id=p_barbershop_id and a.active
    ),0),
    'payables_open', coalesce((
      select sum(p.amount-p.paid_amount) from public.financial_payables p
      where p.barbershop_id=p_barbershop_id and p.status in ('open','partial')
    ),0),
    'receivables_open', coalesce((
      select sum(r.amount-r.received_amount) from public.financial_receivables r
      where r.barbershop_id=p_barbershop_id and r.status in ('open','partial')
    ),0),
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',a.id,'name',a.name,'account_type',a.account_type,
        'opening_balance',a.opening_balance,'opening_balance_date',a.opening_balance_date,
        'active',a.active,'balance',a.opening_balance+coalesce(movements.balance_delta,0)
      ) order by a.created_at)
      from public.financial_accounts a
      left join lateral (
        select sum(case when m.direction='in' then m.amount else -m.amount end) as balance_delta
        from public.financial_cash_movements m
        where m.barbershop_id=a.barbershop_id and m.account_id=a.id
          and m.occurred_at::date >= a.opening_balance_date
      ) movements on true
      where a.barbershop_id=p_barbershop_id and a.active
    ),'[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.financial_dashboard_summary(uuid) from public,anon;
grant execute on function public.financial_dashboard_summary(uuid) to authenticated;
