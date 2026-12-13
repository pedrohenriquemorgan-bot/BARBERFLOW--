-- pgTAP: isolamento, privilégios e integridade da fundação (migrações 1 a 6).
-- Rodar contra banco LOCAL/DEV descartável: `supabase test db`
begin;
select plan(18);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test', '{"full_name":"Usuario A"}'),
  ('00000000-0000-0000-0000-0000000000b1', 'b@example.test', '{"full_name":"Usuario B"}');

select is((select count(*) from public.profiles
           where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1')),
          2::bigint, '1. profiles criados pelo trigger de auth.users');

-- ===== usuário A =====
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);

select lives_ok($$ select public.create_barbershop('Barbearia Central', 'barbearia-central','+5511999999999', '01001000', 'Praça da Sé', '100', null, 'Sé', 'São Paulo', 'SP', null) $$,
  '2. A cria barbearia');
select is((select count(*) from public.barbershops), 1::bigint, '3. A vê a própria barbearia');
select is((select count(*) from public.memberships where role = 'owner'), 1::bigint, '4. membership owner criado');
select is((select phone from public.barbershops limit 1), '+5511999999999', '5. telefone comercial normalizado e salvo');
select is((select address from public.barbershops limit 1), 'Praça da Sé, 100, Sé, São Paulo - SP, 01001000', '6. endereço completo montado e salvo');
select throws_ok($$ select public.create_barbershop('Reservada', 'admin','+5511999999999', '01001000', 'Praça da Sé', '100', null, 'Sé', 'São Paulo', 'SP', null) $$, '23514', null,
  '5. slug reservado é rejeitado');
select throws_ok($$ update public.barbershops set owner_id = '00000000-0000-0000-0000-0000000000b1' $$, '42501', null,
  '6. A não altera owner_id (sem privilégio de coluna)');
select throws_ok($$ insert into public.memberships (barbershop_id, user_id, role)
                    select id, '00000000-0000-0000-0000-0000000000b1', 'barber' from public.barbershops $$,
  '42501', null, '7. A não cria membership diretamente');
select throws_ok($$ insert into public.admin_users (user_id, role) values ('00000000-0000-0000-0000-0000000000a1','super_admin') $$,
  '42501', null, '8. usuário comum não vira admin');
select is((select count(*) from public.audit_logs), 0::bigint, '9. usuário comum não lê auditoria');

-- ===== usuário B =====
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated","aal":"aal1"}', true);

select is((select count(*) from public.barbershops), 0::bigint, '10. B não vê barbearia de A');
update public.barbershops set name = 'Invadida';
reset role;
select is((select count(*) from public.barbershops where name = 'Invadida'),
          0::bigint, '11. B não altera barbearia de A');

-- ===== anon =====
set local role anon;
select throws_ok($$ select count(*) from public.barbershops $$, '42501', null, '12. anon não lê barbershops');

-- ===== postgres (integridade) =====
reset role;
select throws_ok($$ update public.audit_logs set action = 'x' $$, 'P0001', null, '13. auditoria não aceita UPDATE');
select throws_ok($$ delete from public.audit_logs $$, 'P0001', null, '14. auditoria não aceita DELETE');
select throws_ok($$ insert into public.memberships (barbershop_id, user_id, role)
                    select id, '00000000-0000-0000-0000-0000000000b1', 'owner' from public.barbershops $$,
  '23505', null, '15. segundo owner na mesma barbearia é rejeitado');
  select is(
  (
    select count(*)
    from public.audit_logs
    where action = 'barbershops.insert'
      and entity_id = (
        select id
        from public.barbershops
        where slug = 'barbearia-central'
      )
  ),
  1::bigint,
  '16. criação da barbearia gerou exatamente uma auditoria'
); 
select * from finish();
rollback;
