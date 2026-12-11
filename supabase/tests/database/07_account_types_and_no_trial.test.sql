-- pgTAP: classificação confiável de contas e criação do trial comercial.
begin;
select plan(5);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000d1', 'business-account@example.test', '{"full_name":"Conta Empresa","account_type":"business"}'),
  ('00000000-0000-0000-0000-0000000000e1', 'customer-account@example.test', '{"full_name":"Conta Cliente","account_type":"customer"}');

select is(
  (select account_type from public.profiles where id = '00000000-0000-0000-0000-0000000000d1'),
  'business',
  '1. cadastro empresarial recebe tipo business'
);
select is(
  (select account_type from public.profiles where id = '00000000-0000-0000-0000-0000000000e1'),
  'customer',
  '2. cadastro de cliente recebe tipo customer'
);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal1"}', true);

select lives_ok($$ select public.create_barbershop(
  'Barbearia sem trial', 'barbearia-sem-trial', '+5511999999999',
  '01001000', 'Praça da Sé', '100', null, 'Sé', 'São Paulo', 'SP', null
) $$, '3. conta business consegue cadastrar barbearia');

select is(
  (select count(*) from public.subscriptions s
   join public.barbershops b on b.id = s.barbershop_id
   where b.slug = 'barbearia-sem-trial'),
  1::bigint,
  '4. cadastro empresarial cria uma assinatura de trial'
);

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated","aal":"aal1"}', true);

select throws_ok($$ select public.create_barbershop(
  'Tentativa cliente', 'tentativa-cliente', '+5511999999999',
  '01001000', 'Praça da Sé', '100', null, 'Sé', 'São Paulo', 'SP', null
) $$, '42501', null, '5. conta customer não pode cadastrar barbearia');

select * from finish();
rollback;
