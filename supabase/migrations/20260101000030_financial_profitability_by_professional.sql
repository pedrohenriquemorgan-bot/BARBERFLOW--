create or replace function public.financial_profitability_by_professional(
 p_barbershop_id uuid,p_from date,p_to date
) returns jsonb
language plpgsql stable security definer set search_path=''
as $$
declare v_result jsonb;
begin
 if not private.has_barbershop_role(p_barbershop_id,'owner') then
  raise exception 'forbidden' using errcode='42501';
 end if;
 perform private.assert_operational(p_barbershop_id);
 if p_from is null or p_to is null or p_to<=p_from or p_to-p_from>3660 then
  raise exception 'invalid_period' using errcode='22023';
 end if;
 with revenue as (
  select t.professional_id,
   coalesce(sum(case when t.type='income' then t.amount when t.type='refund' then -t.amount else 0 end),0) as revenue
  from public.financial_transactions t
  where t.barbershop_id=p_barbershop_id and t.status='paid'
   and t.professional_id is not null
   and t.received_at >= (p_from::timestamp at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))
   and t.received_at < (p_to::timestamp at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))
  group by t.professional_id
 ), commission as (
  select e.professional_id,coalesce(sum(e.amount),0) as commission
  from public.commission_entries e
  where e.barbershop_id=p_barbershop_id
   and (e.created_at at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))::date>=p_from
   and (e.created_at at time zone (select b.timezone from public.barbershops b where b.id=p_barbershop_id))::date<p_to
  group by e.professional_id
 ), ids as (
  select professional_id from revenue union select professional_id from commission
 )
 select jsonb_build_object(
  'from',p_from,'to',p_to,
  'professionals',coalesce(jsonb_agg(jsonb_build_object(
   'professional_id',p.id,'name',p.display_name,
   'revenue',coalesce(r.revenue,0),'commission',coalesce(c.commission,0),
   'contribution',coalesce(r.revenue,0)-coalesce(c.commission,0)
  ) order by coalesce(r.revenue,0) desc),'[]'::jsonb)
 ) into v_result
 from ids i join public.professionals p on p.id=i.professional_id and p.barbershop_id=p_barbershop_id
 left join revenue r on r.professional_id=i.professional_id
 left join commission c on c.professional_id=i.professional_id;
 return coalesce(v_result,jsonb_build_object('from',p_from,'to',p_to,'professionals','[]'::jsonb));
end;
$$;
revoke all on function public.financial_profitability_by_professional(uuid,date,date) from public,anon;
grant execute on function public.financial_profitability_by_professional(uuid,date,date) to authenticated;
