begin;
select plan(5);
insert into auth.users(id,email,email_confirmed_at) values
 ('00000000-0000-0000-0000-0000000000c2','finance-goals-owner@example.test',now());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated","aal":"aal1"}',true);
do $test$ begin
 perform set_config('test.goals_shop',public.create_barbershop(
  'Metas Teste','metas-teste','+5511999999996','01001000','Praça da Sé','102',null,'Sé','São Paulo','SP',null
 )::text,true);
end $test$;
reset role;
update public.subscriptions
set status = 'cancelled', cancelled_at = now()
where barbershop_id = current_setting('test.goals_shop')::uuid and status = 'trialing';

insert into public.plans(id,name,price,max_professionals,active)
values('11111111-1111-1111-1111-111111111114','Plano Metas teste',39.99,10,true);
insert into public.subscriptions(barbershop_id,plan_id,status,current_period_start,current_period_end,contracted_price)
values(current_setting('test.goals_shop')::uuid,'11111111-1111-1111-1111-111111111114','active',now()-interval '1 minute',now()+interval '30 days',39.99);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated","aal":"aal1"}',true);
select lives_ok($test$ select public.financial_save_goal(current_setting('test.goals_shop')::uuid,'income',date_trunc('month',current_date)::date,12000,null) $test$,'1. cria meta mensal de receita');
select lives_ok($test$ select public.financial_save_goal(current_setting('test.goals_shop')::uuid,'income',date_trunc('month',current_date)::date,15000,'Atualizada') $test$,'2. atualiza a mesma meta do mês');
select is((select count(*)::integer from public.financial_goals where barbershop_id=current_setting('test.goals_shop')::uuid and goal_kind='income'),1,'3. mantém uma meta por tipo e mês');
select is((select target_amount from public.financial_goals where barbershop_id=current_setting('test.goals_shop')::uuid and goal_kind='income'),15000::numeric,'4. persiste o valor atualizado');
select is((public.financial_profitability_by_professional(current_setting('test.goals_shop')::uuid,current_date,current_date+1)->'professionals'), '[]'::jsonb,'5. retorna lista vazia sem receitas profissionais');
select * from finish();
rollback;
