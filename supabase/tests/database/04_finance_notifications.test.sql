-- pgTAP: notificações, financeiro (BF-021), comissões e administração (migrações 13 a 15).
begin;
select plan(19);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test', now()),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.test', now());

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

insert into public.memberships (barbershop_id, user_id, role) values (current_setting('test.shop')::uuid, '00000000-0000-0000-0000-0000000000b1', 'barber');
insert into public.professionals (id, barbershop_id, membership_id, display_name)
  select 'cccccccc-0000-0000-0000-00000000000a', m.barbershop_id, m.id, 'Pro A' from public.memberships m where m.user_id = '00000000-0000-0000-0000-0000000000a1';
insert into public.professionals (id, barbershop_id, membership_id, display_name)
  select 'cccccccc-0000-0000-0000-00000000000b', m.barbershop_id, m.id, 'Pro B' from public.memberships m where m.user_id = '00000000-0000-0000-0000-0000000000b1';
insert into public.services (id, barbershop_id, name, default_price, default_duration_minutes)
  values ('dddddddd-0000-0000-0000-000000000001', current_setting('test.shop')::uuid, 'Corte', 40, 40);
insert into public.professional_services (barbershop_id, professional_id, service_id, price, duration_minutes)
  values (current_setting('test.shop')::uuid, 'cccccccc-0000-0000-0000-00000000000a', 'dddddddd-0000-0000-0000-000000000001', 40, 40);
insert into public.working_hours (barbershop_id, professional_id, weekday, start_time, end_time)
  select current_setting('test.shop')::uuid, 'cccccccc-0000-0000-0000-00000000000a', g, time '09:00', time '18:00' from generate_series(0, 6) g;

-- ===== notificações =====
do $$ begin
  perform set_config('test.slot1', (select slot_starts_at::text from private.compute_slots(current_setting('test.shop')::uuid,
    'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001', current_date + 2) order by 1 limit 1), true);
  perform public.create_public_appointment(current_setting('test.shop')::uuid,'cccccccc-0000-0000-0000-00000000000a','dddddddd-0000-0000-0000-000000000001',
    current_setting('test.slot1')::timestamptz, 'Cliente X', '+5511999990001', true, 'booking_form');
  perform set_config('test.appt', (select id::text from public.appointments where customer_phone_snapshot = '+5511999990001'), true);
end $$;
select is((select count(*) from public.notifications where appointment_id = current_setting('test.appt')::uuid and event_type = 'request_received' and audience = 'customer'),
  1::bigint, '1. solicitação gera aviso ao cliente (consentimento dado)');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);
select is((select public.approve_appointment(current_setting('test.appt')::uuid)), 'confirmed', '2. proprietário aprova');
select throws_ok($$ select count(*) from public.notifications $$, '42501', null, '3. fila de notificações inacessível pela API');
reset role;
select is((select count(*) from public.notifications where appointment_id = current_setting('test.appt')::uuid and event_type in ('reminder_24h','reminder_2h') and status = 'pending'),
  2::bigint, '4. aprovação agenda os lembretes de 24 h e 2 h');
select is((select count(*) from private.claim_notification_jobs(10, 60) where audience = 'customer'), 2::bigint, '5. worker reserva só o que está vencido (aprovado e solicitação)');
update public.customer_details set whatsapp_consent = false, whatsapp_consent_at = null, whatsapp_consent_source = null;
select lives_ok($$ select private.complete_notification_job(id, false, null, null, 'timeout') from public.notifications where status = 'sending' limit 1 $$,
  '6. falha devolve a tarefa à fila com nova tentativa');
select is((select count(*) from private.claim_notification_jobs(10, 60)), 0::bigint, '7. consentimento revogado cancela envios pendentes (rechecado no envio)');

-- ===== financeiro =====
insert into public.appointments (id, barbershop_id, customer_id, professional_id, service_id, starts_at, ends_at, status, price_snapshot,
  duration_snapshot_minutes, service_name_snapshot, professional_name_snapshot, customer_name_snapshot, customer_phone_snapshot, origin)
select 'eeeeeeee-0000-0000-0000-000000000001', barbershop_id, customer_id, professional_id, service_id, now() - interval '3 hours',
  now() - interval '3 hours' + interval '40 minutes', 'confirmed', 40, 40, 'Corte', 'Pro A', 'Cliente X', '+5511999990001', 'staff'
from public.appointments where id = current_setting('test.appt')::uuid;
update public.appointments set status = 'completed' where id = 'eeeeeeee-0000-0000-0000-000000000001';
select is((select count(*) from public.payment_methods where barbershop_id = current_setting('test.shop')::uuid), 4::bigint, '8. formas de pagamento iniciais criadas');

-- Fixture: cria a regra já vigente no horário do atendimento (há 3 horas).
-- A inserção direta é exclusiva do teste; a aplicação usa set_commission_rule.
reset role;
insert into public.commission_rules
  (barbershop_id, professional_id, service_id, kind, value, valid_from, created_by)
values
  (current_setting('test.shop')::uuid,
   'cccccccc-0000-0000-0000-00000000000a',
   null, 'percent', 50, now() - interval '4 hours',
   '00000000-0000-0000-0000-0000000000a1');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);

do $$ begin perform set_config('test.pm', (select id::text from public.payment_methods where name = 'Pix'), true);
  perform set_config('test.pay1', public.register_appointment_payment('eeeeeeee-0000-0000-0000-000000000001', 15, current_setting('test.pm')::uuid, 'key-pay-0001')::text, true); end $$;
select is((select public.register_appointment_payment('eeeeeeee-0000-0000-0000-000000000001', 15, current_setting('test.pm')::uuid, 'key-pay-0001'))::text,
  current_setting('test.pay1'), '9. mesma chave de idempotência devolve o mesmo lançamento');
select throws_ok($$ select public.register_appointment_payment('eeeeeeee-0000-0000-0000-000000000001', 30, current_setting('test.pm')::uuid, 'key-pay-0002') $$,
  'overpayment', '10. pagamentos não podem exceder o valor devido');
select lives_ok($$ select public.register_appointment_payment('eeeeeeee-0000-0000-0000-000000000001', 25, current_setting('test.pm')::uuid, 'key-pay-0003') $$,
  '11. pagamento parcial restante quitado');
select lives_ok($$ select public.void_and_replace_payment(current_setting('test.pay1')::uuid, 'valor digitado errado', 15, current_setting('test.pm')::uuid, now(), 'key-fix-0001') $$,
  '12. BF-021: anula e substitui o lançamento');
reset role;
select is((select status from public.financial_transactions where id = current_setting('test.pay1')::uuid), 'voided', '13. original permanece no banco como voided');
select throws_ok($$ delete from public.financial_transactions $$, 'P0001', null, '14. lançamento financeiro não pode ser apagado');
select is((select sum(amount) from public.commission_entries), 20.00::numeric, '15. comissão de 50% sobre 40 recebidos = 20 (anulação gerou estorno rastreável)');

-- ===== isolamento do barbeiro e administração =====
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated","aal":"aal1"}', true);
select is((select count(*) from public.commission_entries), 0::bigint, '16. barbeiro não vê comissão do colega');
select throws_ok($$ select public.register_appointment_payment('eeeeeeee-0000-0000-0000-000000000001', 1, current_setting('test.pm')::uuid, 'key-pay-0009') $$, '42501', null,
  '17. barbeiro não registra pagamento');
select throws_ok($$ select public.admin_set_barbershop_status(current_setting('test.shop')::uuid, 'suspended', 'tentativa indevida') $$, '42501', null,
  '18. usuário comum não suspende barbearia');
reset role;
insert into public.admin_users (user_id, role) values ('00000000-0000-0000-0000-0000000000a1', 'super_admin');
select throws_ok($$ update public.admin_users set status = 'inactive' $$, 'P0001', null, '19. último super_admin não pode ser desativado');

select * from finish();
rollback;
