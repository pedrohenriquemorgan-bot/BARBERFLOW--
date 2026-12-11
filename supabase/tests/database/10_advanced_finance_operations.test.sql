-- pgTAP: operações transacionais do financeiro avançado.
begin;
select plan(17);

insert into auth.users (id,email,email_confirmed_at) values
 ('00000000-0000-0000-0000-0000000000a1','finance-ops-owner@example.test',now()),
 ('00000000-0000-0000-0000-0000000000b1','finance-ops-outsider@example.test',now());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}',true);
do $$ begin
  perform set_config('test.ops_shop',public.create_barbershop(
    'Finance Ops','finance-ops','+5511999999998','01001000','Praça da Sé','100',null,'Sé','São Paulo','SP',null
  )::text,true);
end $$;
reset role;

update public.subscriptions
set status = 'cancelled', cancelled_at = now()
where barbershop_id = current_setting('test.ops_shop')::uuid and status = 'trialing';

insert into public.plans(id,name,price,max_professionals,active)
values('11111111-1111-1111-1111-111111111112','Plano financeiro teste',39.99,10,true);
insert into public.subscriptions(barbershop_id,plan_id,status,current_period_start,current_period_end,contracted_price)
values(current_setting('test.ops_shop')::uuid,'11111111-1111-1111-1111-111111111112',
 'active',now()-interval '1 minute',now()+interval '30 days',39.99);

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}',true);

select lives_ok($$ select set_config('test.ops_account',
  public.financial_create_account(current_setting('test.ops_shop')::uuid,'Conta bancária','bank',1000,current_date)::text,true) $$,
  '1. proprietário cria conta financeira');
select lives_ok($$ select set_config('test.ops_category',
  public.financial_create_category(current_setting('test.ops_shop')::uuid,'expense','Aluguel')::text,true) $$,
  '2. proprietário cria categoria');
select lives_ok($$ select set_config('test.ops_supplier',
  public.financial_create_supplier(current_setting('test.ops_shop')::uuid,'Fornecedor teste')::text,true) $$,
  '3. proprietário cadastra fornecedor');
select lives_ok($$ select set_config('test.ops_payable',
  public.financial_create_payable(current_setting('test.ops_shop')::uuid,'Aluguel da loja',500,current_date,current_date,
    current_setting('test.ops_category')::uuid,current_setting('test.ops_supplier')::uuid,null)::text,true) $$,
  '4. proprietário cria conta a pagar');

select lives_ok($$ select set_config('test.ops_payment',
  public.financial_pay_payable(current_setting('test.ops_payable')::uuid,current_setting('test.ops_account')::uuid,
    200,now(),'payable-key-0001',null)::text,true) $$,
  '5. registra pagamento parcial e movimento de caixa na mesma operação');
select is((select paid_amount from public.financial_payables where id=current_setting('test.ops_payable')::uuid),
  200::numeric,'6. valor pago é atualizado corretamente');
select is((select status from public.financial_payables where id=current_setting('test.ops_payable')::uuid),
  'partial','7. título fica parcialmente pago');
select is(public.financial_pay_payable(current_setting('test.ops_payable')::uuid,current_setting('test.ops_account')::uuid,
    200,now(),'payable-key-0001',null)::text,current_setting('test.ops_payment'),
  '8. retry com a mesma chave não duplica o pagamento');
select throws_ok($$ select public.financial_pay_payable(current_setting('test.ops_payable')::uuid,current_setting('test.ops_account')::uuid,
    400,now(),'payable-key-0002',null) $$,'BF420',null,
  '9. pagamento acima do saldo restante é rejeitado');

select lives_ok($$ select public.financial_transfer(current_setting('test.ops_shop')::uuid,
  current_setting('test.ops_account')::uuid,
  (select id from public.financial_accounts where barbershop_id=current_setting('test.ops_shop')::uuid and name='Caixa principal'),
  50,now(),'transfer-key-0001','Transferência teste') $$,
  '10. transferência entre contas é registrada');
select is((select count(*) from public.financial_cash_movements
  where barbershop_id=current_setting('test.ops_shop')::uuid and transfer_group_id is not null),2::bigint,
  '11. transferência gera duas pernas vinculadas');

select lives_ok($test$ select set_config('test.ops_manual_income',
  public.financial_record_movement(current_setting('test.ops_shop')::uuid,current_setting('test.ops_account')::uuid,
    'in','income',30,now(),'manual-income-01',null,'Receita avulsa')::text,true) $test$,
  '12. lançamento manual registra receita');
select lives_ok($test$ select set_config('test.ops_reversal',
  public.financial_reverse_movement(current_setting('test.ops_manual_income')::uuid,'lançamento duplicado',now(),'reverse-income-01')::text,true) $test$,
  '13. estorno cria movimento compensatório sem apagar o original');
select is((select direction from public.financial_cash_movements where id=current_setting('test.ops_reversal')::uuid),
  'out','14. estorno de entrada gera saída no mesmo caixa');

select is((public.financial_dashboard_summary(current_setting('test.ops_shop')::uuid)->>'cash_in')::numeric,
  30::numeric,'15. resumo agrega entradas sem incluir transferências');
select is((public.financial_dashboard_summary(current_setting('test.ops_shop')::uuid)->>'total_balance')::numeric,
  800::numeric,'16. saldo consolidado soma os saldos de todas as contas');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated","aal":"aal1"}',true);
select throws_ok($test$ select public.financial_create_account(current_setting('test.ops_shop')::uuid,'Conta indevida','bank',0,current_date) $test$,
  '42501',null,'17. outro usuário não pode criar conta na barbearia');

select * from finish();
rollback;
