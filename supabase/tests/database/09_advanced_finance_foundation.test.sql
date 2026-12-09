-- pgTAP: fundação do financeiro avançado e isolamento multiempresa.
begin;
select plan(5);

insert into auth.users (id,email,email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1','finance-owner@example.test',now()),
  ('00000000-0000-0000-0000-0000000000b1','finance-outsider@example.test',now());

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}',true);
select lives_ok($$ select set_config('test.finance_shop',
  public.create_barbershop('Financeira A','financeira-a','+5511999999999','01001000','Praça da Sé','100',null,'Sé','São Paulo','SP',null)::text,true) $$,
  '1. proprietário cria barbearia com a fundação financeira');

select is((select count(*) from public.financial_accounts
  where barbershop_id = current_setting('test.finance_shop')::uuid),1::bigint,
  '2. nova barbearia recebe um caixa principal automaticamente');

select throws_ok($$ insert into public.financial_categories
  (barbershop_id,kind,name,created_by)
  values (current_setting('test.finance_shop')::uuid,'expense','Aluguel','00000000-0000-0000-0000-0000000000a1') $$,
  '42501',null,'3. API não recebe permissão de escrita direta nas categorias');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated","aal":"aal1"}',true);
select is((select count(*) from public.financial_accounts
  where barbershop_id = current_setting('test.finance_shop')::uuid),0::bigint,
  '4. usuário de outra barbearia não enxerga as contas');

select is((select count(*) from public.financial_cash_movements
  where barbershop_id = current_setting('test.finance_shop')::uuid),0::bigint,
  '5. usuário externo não enxerga o livro-caixa');

select * from finish();
rollback;
