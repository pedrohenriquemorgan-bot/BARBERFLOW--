-- Verificações estruturais das features de anotações privadas e serviços múltiplos.
begin;
select plan(14);

select ok(to_regclass('public.professional_notes') is not null, 'tabela de anotações profissionais existe');
select ok(to_regclass('public.appointment_services') is not null, 'tabela de serviços por agendamento existe');
select ok((select relrowsecurity from pg_class where oid = 'public.professional_notes'::regclass), 'RLS habilitada nas anotações');
select ok((select relrowsecurity from pg_class where oid = 'public.appointment_services'::regclass), 'RLS habilitada nos serviços do agendamento');
select has_column('public', 'appointment_services', 'service_name_snapshot', 'serviço mantém snapshot do nome');
select has_column('public', 'appointment_services', 'price_snapshot', 'serviço mantém snapshot do preço');
select has_column('public', 'appointment_services', 'duration_snapshot_minutes', 'serviço mantém snapshot da duração');
select ok(to_regprocedure('private.compute_slots_multi_services(uuid,uuid,uuid[],date)') is not null, 'motor de disponibilidade aceita lista de serviços');
select ok(to_regprocedure('public.get_public_available_slots_multi_services(uuid,uuid,uuid[],date)') is not null, 'RPC pública de horários aceita lista de serviços');
select ok(to_regprocedure('public.create_public_appointment_multi_services(uuid,uuid,uuid[],timestamp with time zone,text,text,boolean,text)') is not null, 'RPC pública cria agendamento com vários serviços');
select ok(to_regprocedure('public.request_appointment_reschedule(text,timestamp with time zone)') is not null, 'reagendamento preserva a lista de serviços');
select ok(not has_table_privilege('anon', 'public.professional_notes', 'select'), 'anon não pode ler anotações');
select ok(not has_table_privilege('authenticated', 'public.professional_notes', 'insert'), 'inserção de anotações depende de privilégio por coluna');
select ok(not has_table_privilege('authenticated', 'public.appointment_services', 'insert'), 'cliente autenticado não pode alterar os serviços do agendamento diretamente');

select * from finish();
rollback;
