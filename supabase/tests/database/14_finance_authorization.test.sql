-- pgTAP: legacy finance RPCs must enforce owner authorization at the database boundary.
begin;
select plan(4);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'finance-owner@example.test',
   '{"full_name":"Dono Financeiro","account_type":"business"}'),
  ('00000000-0000-0000-0000-0000000000e2', 'finance-barber@example.test',
   '{"full_name":"Barbeiro Financeiro","account_type":"barber"}');

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated","aal":"aal1"}',
  true
);
select set_config(
  'test.finance_shop_id',
  public.create_barbershop(
    'Barbearia Financeira Teste', 'barbearia-financeira-teste',
    '+5511988888888', '01001000', 'Praça da Sé', '101',
    null, 'Sé', 'São Paulo', 'SP', null
  )::text,
  true
);

reset role;
insert into public.memberships (barbershop_id, user_id, role, status, joined_at)
values (
  current_setting('test.finance_shop_id')::uuid,
  '00000000-0000-0000-0000-0000000000e2',
  'barber', 'active', now()
);

set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$ select public.register_expense(
       current_setting('test.finance_shop_id')::uuid,
       'Insumos', 10, current_date, null, null
     ) $$,
  '42501',
  'forbidden',
  '1. barbeiro não pode registrar despesas'
);

select is(
  (select count(*) from public.expenses
   where barbershop_id = current_setting('test.finance_shop_id')::uuid),
  0::bigint,
  '2. tentativa negada não cria lançamento financeiro'
);

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated","aal":"aal1"}',
  true
);

select lives_ok(
  $$ select public.register_expense(
       current_setting('test.finance_shop_id')::uuid,
       'Insumos', 10, current_date, null, null
     ) $$,
  '3. proprietário consegue registrar despesas'
);

select is(
  (select count(*) from public.expenses
   where barbershop_id = current_setting('test.finance_shop_id')::uuid),
  1::bigint,
  '4. proprietário cria exatamente um lançamento'
);

select * from finish();
rollback;
