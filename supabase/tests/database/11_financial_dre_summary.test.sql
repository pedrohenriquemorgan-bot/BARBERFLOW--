-- pgTAP: DRE por competência separada do fluxo de caixa.
begin;
select plan(8);
insert into auth.users (id,email,email_confirmed_at) values
 ('00000000-0000-0000-0000-0000000000c1','finance-dre-owner@example.test',now());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal1"}',true);
do $test$ begin
 perform set_config('test.dre_shop',public.create_barbershop(
  'DRE Teste','dre-teste','+5511999999997','01001000','Praça da Sé','101',null,'Sé','São Paulo','SP',null
 )::text,true);
end $test$;
reset role;
update public.subscriptions
set status = 'cancelled', cancelled_at = now()
where barbershop_id = current_setting('test.dre_shop')::uuid and status = 'trialing';

insert into public.plans(id,name,price,max_professionals,active)
values('11111111-1111-1111-1111-111111111113','Plano DRE teste',39.99,10,true);
insert into public.subscriptions(barbershop_id,plan_id,status,current_period_start,current_period_end,contracted_price)
values(current_setting('test.dre_shop')::uuid,'11111111-1111-1111-1111-111111111113','active',now()-interval '1 minute',now()+interval '30 days',39.99);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal1"}',true);
select set_config('test.dre_category',public.financial_create_category(current_setting('test.dre_shop')::uuid,'expense','Aluguel')::text,true);
select set_config('test.dre_payable',public.financial_create_payable(current_setting('test.dre_shop')::uuid,'Aluguel competência',500,current_date,current_date,current_setting('test.dre_category')::uuid,null,null)::text,true);
select set_config('test.dre_receivable',public.financial_create_receivable(current_setting('test.dre_shop')::uuid,'Serviços competência',300,current_date,current_date,null,null,'Cliente teste',null)::text,true);
select lives_ok($test$ select public.financial_record_movement(current_setting('test.dre_shop')::uuid,
 (select id from public.financial_accounts where barbershop_id=current_setting('test.dre_shop')::uuid and name='Caixa principal'),
 'in','income',30,now(),'dre-manual-0001',null,'Receita avulsa') $test$,'1. registra receita manual');
select is((public.financial_dre_summary(current_setting('test.dre_shop')::uuid,current_date,current_date+1)->>'income_total')::numeric,330::numeric,'2. DRE soma recebíveis e receita manual');
select is((public.financial_dre_summary(current_setting('test.dre_shop')::uuid,current_date,current_date+1)->>'expenses_total')::numeric,500::numeric,'3. DRE soma despesas por competência');
select is((public.financial_dre_summary(current_setting('test.dre_shop')::uuid,current_date,current_date+1)->>'result')::numeric,-170::numeric,'4. DRE calcula resultado após despesas');
select is((public.financial_cashflow_summary(current_setting('test.dre_shop')::uuid,current_date,current_date+1)->>'cash_in')::numeric,30::numeric,'5. fluxo de caixa considera somente receita já movimentada');
select is((public.financial_cashflow_summary(current_setting('test.dre_shop')::uuid,current_date,current_date+1)->>'cash_out')::numeric,0::numeric,'6. títulos em aberto não são tratados como pagamentos');
select is((public.financial_cashflow_summary(current_setting('test.dre_shop')::uuid,current_date,current_date+1)->>'net_cashflow')::numeric,30::numeric,'7. fluxo líquido usa entradas e saídas realizadas');
select throws_ok($test$ select public.financial_dre_summary(current_setting('test.dre_shop')::uuid,current_date,current_date) $test$,'22023',null,'8. período vazio é rejeitado');
select * from finish();
rollback;
