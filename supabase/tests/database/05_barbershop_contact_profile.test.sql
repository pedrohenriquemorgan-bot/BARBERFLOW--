-- pgTAP: cadastro, edição protegida, compatibilidade legada e vitrine pública (migration 19).
-- Executar apenas em banco local/descartável após aplicar as migrations.
begin;
select plan(15);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner-contact@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'barber-contact@example.test', now());

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);

select lives_ok($$ select public.create_barbershop(
  'Barbearia Central', 'barbearia-central', '+5511999999999', '01001000',
  'Praça da Sé', '100', null, 'Sé', 'São Paulo', 'SP',
  'https://www.instagram.com/barbeariacentral'
) $$, '1. proprietário cria barbearia com contato completo');

select set_config('test.contact_shop',
  (select id::text from public.barbershops where slug = 'barbearia-central'), true);

select is((select phone from public.barbershops where id = current_setting('test.contact_shop')::uuid),
  '+5511999999999', '2. telefone fica salvo em E.164');
select is((select address from public.barbershops where id = current_setting('test.contact_shop')::uuid),
  'Praça da Sé, 100, Sé, São Paulo - SP, 01001000', '3. endereço público é montado');
select is((select instagram_url from public.barbershops where id = current_setting('test.contact_shop')::uuid),
  'https://www.instagram.com/barbeariacentral', '4. Instagram opcional é salvo');

select lives_ok($$ update public.barbershops set
  phone = '+5511988887777',
  postal_code = '01310100',
  street = 'Avenida Paulista',
  street_number = '900',
  neighborhood = 'Bela Vista',
  city = 'São Paulo',
  state = 'SP',
  address = 'Avenida Paulista, 900, Bela Vista, São Paulo - SP, 01310100',
  instagram_url = null
  where id = current_setting('test.contact_shop')::uuid $$,
  '5. proprietário consegue editar endereço e contato');
select is((select phone from public.barbershops where id = current_setting('test.contact_shop')::uuid),
  '+5511988887777', '6. telefone editado foi persistido');
select is((select instagram_url from public.barbershops where id = current_setting('test.contact_shop')::uuid),
  null, '7. proprietário consegue remover Instagram');

reset role;
-- A vitrine pública exige assinatura operacional; o teste ativa uma assinatura
-- isolada em vez de depender de trial automático, removido na migration 22.
update public.subscriptions
set status = 'cancelled', cancelled_at = now()
where barbershop_id = current_setting('test.contact_shop')::uuid and status = 'trialing';

insert into public.plans (id, name, price, max_professionals, active)
values ('11111111-1111-1111-1111-111111111111', 'Plano teste vitrine', 39.99, 10, true);
insert into public.subscriptions (
  barbershop_id, plan_id, status, current_period_start, current_period_end, contracted_price
) values (
  current_setting('test.contact_shop')::uuid,
  '11111111-1111-1111-1111-111111111111',
  'active', now() - interval '1 minute', now() + interval '30 days', 39.99
);
insert into public.barbershops (owner_id, name, slug)
values ('00000000-0000-0000-0000-0000000000a1', 'Loja antiga', 'loja-antiga');
insert into public.memberships (barbershop_id, user_id, role)
select id, '00000000-0000-0000-0000-0000000000a1', 'owner'
from public.barbershops where slug = 'loja-antiga';
insert into public.memberships (barbershop_id, user_id, role)
select id, '00000000-0000-0000-0000-0000000000b1', 'barber'
from public.barbershops where slug = 'barbearia-central';

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ update public.barbershops set name = 'Loja antiga atualizada'
  where slug = 'loja-antiga' $$,
  '8. proprietário consegue editar registro antigo sem endereço estruturado');
select is((select name from public.barbershops where slug = 'loja-antiga'),
  'Loja antiga atualizada', '9. atualização do registro antigo foi persistida');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ update public.barbershops set phone = '+5511977776666'
  where id = current_setting('test.contact_shop')::uuid $$,
  '10. barbeiro não consegue editar contato comercial');
select is((select phone from public.barbershops where id = current_setting('test.contact_shop')::uuid),
  '+5511988887777', '11. RLS mantém o telefone original após tentativa do barbeiro');

reset role;
set local role service_role;
select is(
  public.get_public_barbershop('barbearia-central') -> 'barbershop' ->> 'phone',
  '+5511988887777', '12. vitrine pública retorna telefone atualizado');
select is(
  public.get_public_barbershop('barbearia-central') -> 'barbershop' ->> 'postal_code',
  '01310100', '13. vitrine pública retorna endereço estruturado');
select is(
  public.get_public_barbershop('barbearia-central') -> 'barbershop' ->> 'instagram_url',
  null, '14. vitrine pública respeita Instagram removido');

reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);
select throws_ok($test$ select public.create_barbershop(
  'Instagram inválido', 'instagram-invalido', '+5511999999999', '01001000',
  'Praça da Sé', '100', null, 'Sé', 'São Paulo', 'SP',
  'https://example.com/perfil'
) $test$, '23514', null, '15. URL que não pertence ao Instagram é rejeitada');

select * from finish();
rollback;
