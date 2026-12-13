-- pgTAP: barber self-service join flow; a reusable code creates requests, never direct access.
begin;
select plan(9);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'join-owner@example.test', '{"full_name":"Dono da Barbearia","account_type":"business"}'),
  ('00000000-0000-0000-0000-0000000000f2', 'join-barber@example.test', '{"full_name":"João Barbeiro","account_type":"barber"}'),
  ('00000000-0000-0000-0000-0000000000f3', 'join-customer@example.test', '{"full_name":"Cliente Teste","account_type":"customer"}');

select is(
  (select account_type from public.profiles where id = '00000000-0000-0000-0000-0000000000f2'),
  'barber',
  '1. cadastro profissional recebe account_type barber'
);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated","aal":"aal1"}', true);

select set_config('test.join_shop_id', public.create_barbershop(
  'Barbearia Código', 'barbearia-codigo-teste', '+5511999999999',
  '01001000', 'Praça da Sé', '100', null, 'Sé', 'São Paulo', 'SP', null
)::text, true);

select set_config('test.join_code',
  public.generate_barbershop_join_code(current_setting('test.join_shop_id')::uuid), true);

select ok(
  length(current_setting('test.join_code')) = 23,
  '2. proprietário gera código reutilizável no formato BF-XXXXXXXXXXXXXXXXXXXX'
);

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000f2","role":"authenticated","aal":"aal1"}', true);

select is(
  (select barbershop_name from public.request_barbershop_access(current_setting('test.join_code'))),
  'Barbearia Código',
  '3. barbeiro usa o código e cria uma solicitação'
);

select lives_ok(
  $ do $do$
     begin
       for i in 1..9 loop
         perform 1 from public.request_barbershop_access(current_setting('test.join_code'));
       end loop;
     end
     $do$ $,
  '4. solicitações repetidas permitidas até o limite não duplicam o pedido pendente'
);

select throws_ok(
  $ select * from public.request_barbershop_access(current_setting('test.join_code')) $,
  'P0001',
  'join_rate_limited',
  '5. novas tentativas são limitadas por usuário'
);

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated","aal":"aal1"}', true);

select lives_ok(
  $$ select public.review_barber_join_request(
       (select id from public.barber_join_requests
        where barbershop_id = current_setting('test.join_shop_id')::uuid
          and user_id = '00000000-0000-0000-0000-0000000000f2'
          and status = 'pending'),
       true
     ) $$,
  '6. proprietário aprova a solicitação'
);

select is(
  (select count(*) from public.memberships
   where barbershop_id = current_setting('test.join_shop_id')::uuid
     and user_id = '00000000-0000-0000-0000-0000000000f2'
     and role = 'barber' and status = 'active'),
  1::bigint,
  '7. aprovação cria vínculo ativo de barbeiro'
);

select is(
  (select count(*) from public.professionals
   where barbershop_id = current_setting('test.join_shop_id')::uuid
     and display_name = 'João Barbeiro'),
  1::bigint,
  '8. aprovação cria o perfil profissional'
);

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000f3","role":"authenticated","aal":"aal1"}', true);

select throws_ok(
  $$ select * from public.request_barbershop_access(current_setting('test.join_code')) $$,
  '42501',
  null,
  '9. conta de cliente não pode solicitar entrada na equipe'
);

select * from finish();
rollback;
