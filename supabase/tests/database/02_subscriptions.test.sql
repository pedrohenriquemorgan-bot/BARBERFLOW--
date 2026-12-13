-- pgTAP: assinaturas, acesso operacional, histórico legado e limite de profissionais.
begin;
select plan(25);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'c@example.test');

insert into public.plans (id, name, price, max_professionals, active) values
  ('11111111-1111-1111-1111-111111111111', 'Plano teste ativo', 0, 1, true),
  ('22222222-2222-2222-2222-222222222222', 'Plano teste inativo', 0, 1, false);

-- ===== A cria barbearia com trial automático =====
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);

select lives_ok($$ select public.create_barbershop('Loja A', 'loja-a','+5511999999999', '01001000', 'Praça da Sé', '100', null, 'Sé', 'São Paulo', 'SP', null) $$, '1. A cria barbearia');
select lives_ok($$ select set_config('test.shop', (select id::text from public.barbershops), true) $$, '2. guarda id');
select is((select count(*) from public.subscriptions), 1::bigint, '3. cadastro cria exatamente uma assinatura');
select is((select status from public.subscriptions where barbershop_id = current_setting('test.shop')::uuid), 'trialing',
  '4. assinatura começa em trialing');
select is((select trial_ends_at - trial_started_at from public.subscriptions where barbershop_id = current_setting('test.shop')::uuid), interval '7 days',
  '5. trial tem duração exata de 7 dias');
select is(private.is_subscription_operational(current_setting('test.shop')::uuid), true,
  '6. barbearia fica operacional durante o trial');
select is((select count(*) from public.plans), 1::bigint, '7. só planos ativos são visíveis');
select throws_ok($$ insert into public.subscriptions (barbershop_id, status)
                    values (current_setting('test.shop')::uuid, 'blocked') $$, '42501', null,
  '8. proprietário não cria assinatura diretamente');
select throws_ok($$ select count(*) from public.webhook_events $$, '42501', null,
  '9. webhook_events inacessível pela API');

-- ===== C (estranho) =====
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.subscriptions), 0::bigint, '10. estranho não lê assinaturas');
select is((select count(*) from public.my_subscription_access(current_setting('test.shop')::uuid)), 0::bigint,
  '11. estranho não obtém estado de acesso');

-- ===== postgres: imutabilidade e histórico do trial automático =====
reset role;
select set_config('request.jwt.claims', '{}', true);

select lives_ok($$ update public.subscriptions set status = 'cancelled', cancelled_at = now()
                   where barbershop_id = current_setting('test.shop')::uuid $$, '12. registro histórico de trial pode ser cancelado');
select throws_ok($$ insert into public.subscriptions (barbershop_id, status, trial_started_at, trial_ends_at)
                    values (current_setting('test.shop')::uuid, 'trialing', now(), now() + interval '168 hours') $$,
  '23505', null, '13. segundo trial histórico da mesma barbearia é rejeitado');
select throws_ok($$ update public.subscriptions set trial_started_at = trial_started_at - interval '1 day',
                    trial_ends_at = trial_ends_at - interval '1 day'
                    where barbershop_id = current_setting('test.shop')::uuid $$,
  'P0001', null, '14. datas do trial histórico são imutáveis');
select throws_ok($$ update public.subscriptions set status = 'active' where barbershop_id = current_setting('test.shop')::uuid $$,
  'P0001', null, '15. cancelled não volta para active');

-- ===== trial legado vencido =====
insert into public.barbershops (id, owner_id, name, slug) values
  ('aaaaaaaa-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'Vencida', 'loja-vencida');
insert into public.memberships (barbershop_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'owner');
insert into public.subscriptions (barbershop_id, status, trial_started_at, trial_ends_at) values
  ('aaaaaaaa-0000-0000-0000-000000000002', 'trialing', now() - interval '10 days', now() - interval '3 days');

select is(private.is_subscription_operational('aaaaaaaa-0000-0000-0000-000000000002'), false,
  '16. trial legado vencido não é operacional (sem depender do job)');
select is(private.expire_barbershop_trials(), 1, '17. job bloqueia trial legado vencido');
select is((select status from public.subscriptions where barbershop_id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  'blocked', '18. trial legado vencido passa a blocked');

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
  '19. proprietário pode atuar como profissional sem consumir vaga');
select lives_ok($$ insert into public.professionals (barbershop_id, membership_id, display_name)
                   values ('aaaaaaaa-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000002', 'Barbeiro contratado') $$,
  '20. barbeiro contratado ocupa a única vaga do plano');
select throws_ok($$ insert into public.professionals (barbershop_id, membership_id, display_name)
                    values ('aaaaaaaa-0000-0000-0000-000000000003', null, 'Profissional manual extra') $$,
  'BF403', null, '20a. profissional manual excede o limite do plano');
select throws_ok($$ insert into public.professionals (barbershop_id, membership_id, display_name)
                    values ('aaaaaaaa-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'Bloqueada') $$,
  'BF402', null, '21. profissional em barbearia bloqueada é rejeitado');

select is(private.is_subscription_operational('aaaaaaaa-0000-0000-0000-000000000003'), true,
  '22. assinatura ativa e vigente mantém acesso operacional');

select is(
  has_function_privilege(
    'authenticated',
    'public.confirm_pix_subscription_payment(uuid, text, text, integer)',
    'EXECUTE'
  ),
  false,
  '23. usuários autenticados não podem confirmar Pix diretamente'
);
select is(
  has_function_privilege(
    'service_role',
    'public.confirm_pix_subscription_payment(uuid, text, text, integer)',
    'EXECUTE'
  ),
  true,
  '24. somente o backend com service_role pode confirmar Pix'
);

select * from finish();
rollback;
