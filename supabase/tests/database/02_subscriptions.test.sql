-- pgTAP: assinaturas, trial, acesso operacional e limite de profissionais (migrações 7 e 8).
begin;
select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'c@example.test');

insert into public.plans (id, name, price, max_professionals, active) values
  ('11111111-1111-1111-1111-111111111111', 'Plano teste ativo', 0, 1, true),
  ('22222222-2222-2222-2222-222222222222', 'Plano teste inativo', 0, 1, false);

-- ===== A cria barbearia =====
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);

select lives_ok($$ select public.create_barbershop('Loja A', 'loja-a',' +5511999999999', '01001000', 'Praça da Sé', '100', null, 'Sé', 'São Paulo', 'SP', null) $$, '1. A cria barbearia');
select lives_ok($$ select set_config('test.shop', (select id::text from public.barbershops), true) $$, '2. guarda id');
select is((select status from public.subscriptions), 'trialing', '3. trial iniciado na criação');
select is((select trial_ends_at - trial_started_at from public.subscriptions), interval '7 days', '4. trial de 7 dias');
select is((select operational from public.my_subscription_access(current_setting('test.shop')::uuid)), true,
  '5. barbearia em trial é operacional');
select is((select count(*) from public.plans), 1::bigint, '6. só planos ativos são visíveis');
select throws_ok($$ update public.subscriptions set status = 'active' $$, '42501', null,
  '7. proprietário não altera status da assinatura');
select throws_ok($$ select count(*) from public.webhook_events $$, '42501', null,
  '8. webhook_events inacessível pela API');

-- ===== C (estranho) =====
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.subscriptions), 0::bigint, '9. estranho não lê assinaturas');
select is((select count(*) from public.my_subscription_access(current_setting('test.shop')::uuid)), 0::bigint,
  '10. estranho não obtém estado de acesso');

-- ===== postgres: teste único =====
reset role;
select lives_ok($$ update public.subscriptions set status = 'cancelled', cancelled_at = now()
                   where barbershop_id = current_setting('test.shop')::uuid $$, '11. cancelamento permitido (trialing -> cancelled)');
select throws_ok($$ insert into public.subscriptions (barbershop_id, status, trial_started_at, trial_ends_at)
                    values (current_setting('test.shop')::uuid, 'trialing', now(), now() + interval '168 hours') $$,
  '23505', null, '12. segundo teste gratuito da mesma barbearia é rejeitado');
select throws_ok($$ update public.subscriptions set trial_started_at = trial_started_at - interval '1 day',
                    trial_ends_at = trial_ends_at - interval '1 day'
                    where barbershop_id = current_setting('test.shop')::uuid $$,
  'P0001', null, '13. datas do trial são imutáveis');
select throws_ok($$ update public.subscriptions set status = 'active' where barbershop_id = current_setting('test.shop')::uuid $$,
  'P0001', null, '14. cancelled não volta para active');

-- ===== trial vencido =====
insert into public.barbershops (id, owner_id, name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Vencida', 'loja-vencida');
insert into public.memberships (barbershop_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'owner');
insert into public.subscriptions (barbershop_id, status, trial_started_at, trial_ends_at) values
  ('aaaaaaaa-0000-0000-0000-000000000002', 'trialing', now() - interval '10 days', now() - interval '3 days');

select is(private.is_subscription_operational('aaaaaaaa-0000-0000-0000-000000000002'), false,
  '15. trial vencido não é operacional (sem depender do job)');
select is(private.expire_barbershop_trials(), 1, '16. job bloqueia 1 trial vencido');
select is((select status from public.subscriptions where barbershop_id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  'blocked', '17. status passou a blocked');

-- ===== limite de profissionais =====
insert into public.barbershops (id, owner_id, name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000c1', 'Limite', 'loja-limite');
insert into public.memberships (id, barbershop_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000c1', 'owner'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000b1', 'barber');
insert into public.subscriptions (barbershop_id, plan_id, status, current_period_start, current_period_end, contracted_price) values
  ('aaaaaaaa-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'active', now(), now() + interval '30 days', 10);

select lives_ok($$ insert into public.professionals (barbershop_id, membership_id, display_name)
                   values ('aaaaaaaa-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000001', 'Dono Barbeiro') $$,
  '18. primeiro profissional dentro do limite');
select throws_ok($$ insert into public.professionals (barbershop_id, membership_id, display_name)
                    values ('aaaaaaaa-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000002', 'Segundo') $$,
  'BF403', null, '19. segundo profissional excede o limite do plano');
select throws_ok($$ insert into public.professionals (barbershop_id, membership_id, display_name)
                    values ('aaaaaaaa-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'Bloqueada') $$,
  'BF402', null, '20. profissional em barbearia bloqueada é rejeitado');

select * from finish();
rollback;
