-- pgTAP: catálogo, disponibilidade, reserva pública, aprovação, reagendamento, cancelamento, convites (migrações 9 a 12).
begin;
select plan(35);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.test', now()),
  ('00000000-0000-0000-0000-0000000000c1', 'c@example.test', now()),
  ('00000000-0000-0000-0000-0000000000d1', 'd@example.test', now());

update public.profiles
set full_name = 'David'
where id = '00000000-0000-0000-0000-0000000000d1';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);
do $$ begin perform set_config('test.shop', public.create_barbershop('Loja A', 'loja-a','+5511999999999', '01001000', 'Praça da Sé', '100', null, 'Sé', 'São Paulo', 'SP', null)::text, true); end $$;
reset role;

-- Migrations atuais não criam trial: os testes operacionais precisam ativar
-- explicitamente uma assinatura de teste, como faria o webhook validado.
update public.subscriptions
set status = 'cancelled', cancelled_at = now()
where barbershop_id = current_setting('test.shop')::uuid and status = 'trialing';

insert into public.plans (id, name, price, max_professionals, active)
values ('11111111-1111-1111-1111-111111111111', 'Plano teste operacional', 39.99, 10, true);
insert into public.subscriptions (
  barbershop_id, plan_id, status, current_period_start, current_period_end, contracted_price
) values (
  current_setting('test.shop')::uuid,
  '11111111-1111-1111-1111-111111111111',
  'active', now() - interval '1 minute', now() + interval '30 days', 39.99
);

insert into public.memberships (barbershop_id, user_id, role)
  values (current_setting('test.shop')::uuid, '00000000-0000-0000-0000-0000000000b1', 'barber');
insert into public.professionals (id, barbershop_id, membership_id, display_name)
  select 'cccccccc-0000-0000-0000-00000000000a', m.barbershop_id, m.id, 'Pro A' from public.memberships m
   where m.user_id = '00000000-0000-0000-0000-0000000000a1';
insert into public.professionals (id, barbershop_id, membership_id, display_name)
  select 'cccccccc-0000-0000-0000-00000000000b', m.barbershop_id, m.id, 'Pro B' from public.memberships m
   where m.user_id = '00000000-0000-0000-0000-0000000000b1';
insert into public.services (id, barbershop_id, name, default_price, default_duration_minutes)
  values ('dddddddd-0000-0000-0000-000000000001', current_setting('test.shop')::uuid, 'Corte', 40, 40);
insert into public.professional_services (barbershop_id, professional_id, service_id, price, duration_minutes)
  select current_setting('test.shop')::uuid, p, 'dddddddd-0000-0000-0000-000000000001', 40, 40
  from unnest(array['cccccccc-0000-0000-0000-00000000000a','cccccccc-0000-0000-0000-00000000000b']::uuid[]) p;
insert into public.working_hours (barbershop_id, professional_id, weekday, start_time, end_time)
  select current_setting('test.shop')::uuid, p, g, time '09:00', time '18:00'
  from unnest(array['cccccccc-0000-0000-0000-00000000000a','cccccccc-0000-0000-0000-00000000000b']::uuid[]) p, generate_series(0, 6) g;

do $$
declare d date := current_date + 2;
begin
  perform set_config('test.day', d::text, true);
  perform set_config('test.slot1', (select slot_starts_at::text from private.compute_slots(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001', d) order by 1 offset 0 limit 1), true);
  perform set_config('test.slot2', (select slot_starts_at::text from private.compute_slots(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001', d) order by 1 offset 1 limit 1), true);
  perform set_config('test.slot3', (select slot_starts_at::text from private.compute_slots(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001', d) order by 1 offset 2 limit 1), true);
  perform set_config('test.slot4', (select slot_starts_at::text from private.compute_slots(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001', d) order by 1 offset 3 limit 1), true);
  perform set_config('test.slot5', (select slot_starts_at::text from private.compute_slots(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001', d) order by 1 offset 4 limit 1), true);
end $$;

select is((select count(*) from private.compute_slots(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001', current_setting('test.day')::date)),
  9::bigint, '1. 09:00-18:00, serviço de 40 min, passo de 60 min = 9 horários');

select is((select count(*) from private.compute_slots(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000b','dddddddd-0000-0000-0000-000000000001', current_setting('test.day')::date)),
  9::bigint, '1a. profissional B também começa no modo padrão');

update public.professionals set slot_mode = 'flexible'
where id = 'cccccccc-0000-0000-0000-00000000000a';

select is((select count(*) from private.compute_slots(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001', current_setting('test.day')::date)),
  13::bigint, '1b. modo flexível gera horários conforme serviço de 40 min');

select is((select count(*) from private.compute_slots(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000b','dddddddd-0000-0000-0000-000000000001', current_setting('test.day')::date)),
  9::bigint, '1c. alterar A não altera a frequência de B');

update public.professionals set slot_mode = 'hourly'
where id = 'cccccccc-0000-0000-0000-00000000000a';

select lives_ok($$ select set_config('test.token', (select access_token from public.create_public_appointment(
  current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001',
  current_setting('test.slot1')::timestamptz,'Cliente X','+5511999990001', true, 'booking_form')), true) $$, '2. reserva pública criada');
do $$ begin perform set_config('test.appt', (select id::text from public.appointments where customer_phone_snapshot = '+5511999990001' order by created_at limit 1), true); end $$;
select is((select status from public.appointments where id = current_setting('test.appt')::uuid), 'pending', '3. nasce pending');
select throws_ok($$ select * from public.create_public_appointment(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001',
  current_setting('test.slot1')::timestamptz,'Outra','+5511999990002', false, null) $$, 'slot_unavailable', '4. mesmo horário não pode ser reservado duas vezes');
select is((select count(*) from private.compute_slots(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001', current_setting('test.day')::date)
  where slot_starts_at = current_setting('test.slot1')::timestamptz), 0::bigint, '5. horário reservado some da disponibilidade');
select throws_ok($$ select public.cancel_appointment_by_token(current_setting('test.token')) $$, 'invalid_state', '6. cliente não cancela solicitação pendente');
select throws_ok($$ insert into public.appointments (barbershop_id, customer_id, professional_id, service_id, starts_at, ends_at, status,
  price_snapshot, duration_snapshot_minutes, service_name_snapshot, professional_name_snapshot, customer_name_snapshot, customer_phone_snapshot, origin)
  select barbershop_id, customer_id, professional_id, service_id, starts_at, ends_at, 'confirmed', price_snapshot, duration_snapshot_minutes,
  service_name_snapshot, professional_name_snapshot, customer_name_snapshot, customer_phone_snapshot, 'staff' from public.appointments $$,
  '23P01', null, '7. o banco impede sobreposição (EXCLUDE)');
select throws_ok($$ insert into public.working_hours (barbershop_id, professional_id, weekday, start_time, end_time)
  values (current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a', 1, '09:30', '10:30') $$,
  '23P01', null, '8. expediente sobreposto é rejeitado');

-- cadastro existente não é alterado pela reserva pública
select lives_ok($$ select * from public.create_public_appointment(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001',
  current_setting('test.slot2')::timestamptz,'Nome Trocado','+5511999990001', false, null) $$, '9. segunda reserva do mesmo telefone');
select is((select name from public.customers where phone = '+5511999990001'), 'Cliente X', '10. nome do cliente existente não foi alterado');

-- ===== barbeiro B =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated","aal":"aal1"}', true);

select lives_ok($$ update public.professionals set slot_mode = 'flexible'
  where id = 'cccccccc-0000-0000-0000-00000000000b' $$,
  '11a. barbeiro altera a própria frequência');
select is((select slot_mode from public.professionals
  where id = 'cccccccc-0000-0000-0000-00000000000b'),
  'flexible', '11b. preferência própria foi atualizada');
with changed as (
  update public.professionals set slot_mode = 'flexible'
  where id = 'cccccccc-0000-0000-0000-00000000000a'
  returning id
)
select is(
  (select count(*) from changed),
  0::bigint,
  '11c. barbeiro não altera a preferência de outro profissional'
);

update public.professionals set slot_mode = 'hourly'
where id = 'cccccccc-0000-0000-0000-00000000000b';

select throws_ok($$ select public.approve_appointment(current_setting('test.appt')::uuid) $$, '42501', null, '11. barbeiro não aprova agendamento de outro profissional');
select is((select count(*) from public.appointments), 0::bigint, '12. barbeiro não vê agenda do colega');
select is((select count(*) from public.customer_details), 0::bigint, '13. barbeiro não lê detalhes/observações de clientes');
select throws_ok($$ select public.create_manual_appointment(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000b','dddddddd-0000-0000-0000-000000000001',
  current_setting('test.slot5')::timestamptz,'Manual','+5511999990003') $$, '42501', null, '14. barbeiro não cria agendamento manual');

-- ===== proprietário A =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);
select is((select public.approve_appointment(current_setting('test.appt')::uuid)), 'confirmed', '15. proprietário aprova');
select throws_ok($$ select public.create_manual_appointment(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001',
  current_setting('test.slot4')::timestamptz + interval '20 minutes','Fora Grade','+5511999990008') $$,
  'BF410', null, '16. agendamento manual rejeita horário fora da frequência');
select lives_ok($$ select public.create_manual_appointment(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001',
  current_setting('test.slot5')::timestamptz,'Manual','+5511999990003') $$, '17. agendamento manual criado');
select is((select status from public.appointments where customer_phone_snapshot = '+5511999990003'), 'confirmed', '18. manual nasce confirmed');
select throws_ok($$ select * from public.create_public_appointment(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001',
  current_setting('test.slot4')::timestamptz,'X Y','+5511999990009', false, null) $$, '42501', null, '18. authenticated não executa a reserva pública');
reset role;

-- ===== reagendamento atômico =====
select lives_ok($$ select set_config('test.child', (select appointment_id::text from public.request_appointment_reschedule(current_setting('test.token'),
  current_setting('test.slot3')::timestamptz)), true) $$, '19. cliente pede reagendamento por token');
select throws_ok($$ select * from public.get_appointment_by_token(current_setting('test.token')) $$,
  'invalid_token', '19a. token antigo é invalidado após solicitar reagendamento');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);
select is((select public.approve_appointment(current_setting('test.child')::uuid)), 'confirmed', '20. aprovação do reagendamento confirma a nova');
reset role;
select is((select status from public.appointments where id = current_setting('test.appt')::uuid), 'cancelled', '21. original foi cancelada na mesma operação');
select ok((select count(*) from public.appointment_events where appointment_id = current_setting('test.appt')::uuid) >= 3, '22. histórico de eventos gerado (criada, aprovada, cancelada)');
select throws_ok($$ select * from public.get_appointment_by_token('token-inexistente') $$, 'invalid_token', '23. token inválido dá erro único');

-- ===== pendente vencido não bloqueia =====
select lives_ok($$ select * from public.create_public_appointment(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001',
  current_setting('test.slot4')::timestamptz,'Vence Logo','+5511999990004', false, null) $$, '24a');
update public.appointments set expires_at = now() - interval '1 minute' where customer_phone_snapshot = '+5511999990004';
select is((select count(*) from private.compute_slots(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001', current_setting('test.day')::date)
  where slot_starts_at = current_setting('test.slot4')::timestamptz), 1::bigint, '24. pendente vencido libera o horário antes do job');

-- ===== convites =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);
do $$ begin perform set_config('test.invite', public.create_barber_invitation(current_setting('test.shop')::uuid, 'D@Example.test'), true); end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$ select public.accept_barber_invitation(current_setting('test.invite')) $$, 'BF404', null, '25. e-mail diferente não aceita o convite');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$ select public.accept_barber_invitation(current_setting('test.invite')) $$, '26. convidado aceita o convite');
reset role;

select * from finish();
rollback;
