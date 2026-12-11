-- pgTAP: profissionais manuais sem conta e inclusão na disponibilidade/vitrine pública.
begin;
select plan(3);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000d1', 'manual-owner@example.test', now());

insert into public.plans (id, name, price, max_professionals, active)
values ('88888888-8888-8888-8888-888888888888', 'Plano teste profissionais manuais', 39.99, 3, true);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal1"}', true);
select set_config('test.manual_shop', public.create_barbershop(
  'Barbearia Manual', 'barbearia-manual', '+5511999999999', '01001000',
  'Praça da Sé', '100', null, 'Sé', 'São Paulo', 'SP', null
)::text, true);
reset role;

update public.subscriptions
set status = 'cancelled', cancelled_at = now()
where barbershop_id = current_setting('test.manual_shop')::uuid and status = 'trialing';

insert into public.subscriptions (
  barbershop_id, plan_id, status, current_period_start, current_period_end, contracted_price
) values (
  current_setting('test.manual_shop')::uuid,
  '88888888-8888-8888-8888-888888888888',
  'active', now() - interval '1 minute', now() + interval '30 days', 39.99
);

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated","aal":"aal1"}', true);
select set_config('test.manual_professional', public.create_manual_professional(
  current_setting('test.manual_shop')::uuid, 'Profissional sem conta'
)::text, true);
reset role;

select is((
  select membership_id
  from public.professionals
  where id = current_setting('test.manual_professional')::uuid
), null::uuid, '1. profissional manual não exige membership/conta');

insert into public.services (id, barbershop_id, name, default_price, default_duration_minutes)
values (
  '99999999-0000-0000-0000-000000000001',
  current_setting('test.manual_shop')::uuid,
  'Corte', 40, 40
);

insert into public.professional_services (
  barbershop_id, professional_id, service_id, price, duration_minutes
) values (
  current_setting('test.manual_shop')::uuid,
  current_setting('test.manual_professional')::uuid,
  '99999999-0000-0000-0000-000000000001',
  40, 40
);

insert into public.working_hours (barbershop_id, professional_id, weekday, start_time, end_time)
select current_setting('test.manual_shop')::uuid,
       current_setting('test.manual_professional')::uuid,
       days.weekday, time '09:00', time '18:00'
from generate_series(0, 6) as days(weekday);

select ok((
  select count(*) > 0
  from private.compute_slots(
    current_setting('test.manual_shop')::uuid,
    current_setting('test.manual_professional')::uuid,
    '99999999-0000-0000-0000-000000000001',
    current_date + 2
  )
), '2. profissional manual recebe horários disponíveis');

set local role service_role;
select is(
  jsonb_array_length(public.get_public_barbershop('barbearia-manual')->'professionals'),
  1,
  '3. profissional manual aparece na vitrine pública'
);

select * from finish();
rollback;
