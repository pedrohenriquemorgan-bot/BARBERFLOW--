-- Financeiro, despesas e comissões.
-- Aprovado: BF-021 (pagamento corrigido fica `voided`, nunca apagado, com motivo, novo lançamento e auditoria);
-- receita só de atendimento concluído; parciais; despesas por proprietário e barbeiros; comissões por barbeiro e serviço com snapshot.
-- Provisórios: só o proprietário registra/anula pagamentos e estornos (PE-14); estorno limitado ao valor ainda não estornado;
-- base da comissão = valor efetivamente recebido, sem desconto (PE-15: não existe desconto no sistema ainda);
-- pagamento parcial não quitado no dia: sinalizado por consulta (public.unsettled_appointments), sem job nem bloqueio (PE-17).

create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 2 and 60),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_methods_barbershop_id_key unique (barbershop_id, id)
);
alter table public.payment_methods enable row level security;
revoke all on table public.payment_methods from anon, authenticated;
create unique index payment_methods_name_key on public.payment_methods (barbershop_id, lower(name));
create trigger payment_methods_set_updated_at before update on public.payment_methods for each row execute function private.set_updated_at();
create trigger payment_methods_keys before update on public.payment_methods for each row execute function private.catalog_keys_guard('barbershop_id');
create trigger payment_methods_audit after insert or update or delete on public.payment_methods for each row execute function private.audit_row_change();
grant select on public.payment_methods to authenticated;
grant insert (barbershop_id, name, active) on public.payment_methods to authenticated;
grant update (name, active) on public.payment_methods to authenticated;
create policy pm_select on public.payment_methods for select to authenticated using (private.is_active_member(barbershop_id));
create policy pm_insert on public.payment_methods for insert to authenticated
  with check (private.has_barbershop_role(barbershop_id, 'owner') and private.is_subscription_operational(barbershop_id));
create policy pm_update on public.payment_methods for update to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') and private.is_subscription_operational(barbershop_id))
  with check (private.has_barbershop_role(barbershop_id, 'owner'));

-- ---------- financial_transactions ----------
create table public.financial_transactions (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  appointment_id uuid,
  professional_id uuid,
  payment_method_id uuid not null,
  type text not null check (type in ('income','refund','adjustment')),
  status text not null default 'paid' check (status in ('pending','paid','voided')),
  amount numeric(12,2) not null check (amount > 0),            -- sempre positivo; o tipo define o sentido
  description text check (description is null or char_length(description) <= 500),
  received_at timestamptz,
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) between 8 and 100),
  reverses_transaction_id uuid,                                 -- estorno -> receita original
  replaces_transaction_id uuid,                                 -- correção BF-021 -> lançamento anulado
  void_reason text,
  voided_by uuid,
  voided_at timestamptz,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ft_barbershop_id_key unique (barbershop_id, id),
  constraint ft_idempotency_key unique (barbershop_id, idempotency_key),
  constraint ft_appointment_fk foreign key (barbershop_id, appointment_id) references public.appointments (barbershop_id, id) on delete restrict,
  constraint ft_professional_fk foreign key (barbershop_id, professional_id) references public.professionals (barbershop_id, id) on delete restrict,
  constraint ft_method_fk foreign key (barbershop_id, payment_method_id) references public.payment_methods (barbershop_id, id) on delete restrict,
  constraint ft_reverses_fk foreign key (barbershop_id, reverses_transaction_id) references public.financial_transactions (barbershop_id, id) on delete restrict,
  constraint ft_replaces_fk foreign key (barbershop_id, replaces_transaction_id) references public.financial_transactions (barbershop_id, id) on delete restrict,
  constraint ft_income_needs_appointment check (type <> 'income' or appointment_id is not null),
  constraint ft_refund_needs_refs check (type <> 'refund' or (appointment_id is not null and reverses_transaction_id is not null)),
  constraint ft_paid_needs_date check (status <> 'paid' or received_at is not null),
  constraint ft_void_consistency check ((status = 'voided') = (voided_at is not null)),
  constraint ft_void_details check (voided_at is null or (void_reason is not null and voided_by is not null))
);
alter table public.financial_transactions enable row level security;
revoke all on table public.financial_transactions from anon, authenticated;
create index ft_appointment_idx on public.financial_transactions (appointment_id);
create index ft_received_idx on public.financial_transactions (barbershop_id, received_at);
create trigger ft_set_updated_at before update on public.financial_transactions for each row execute function private.set_updated_at();
create trigger ft_audit after insert or update on public.financial_transactions for each row execute function private.audit_row_change();

-- Nunca apagar; só pode mudar o estado (pending->paid, ->voided) e os campos de anulação.
create or replace function private.ft_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'financial transactions cannot be deleted'; end if;
  if (to_jsonb(new) - array['status','void_reason','voided_by','voided_at','updated_at'])
     is distinct from (to_jsonb(old) - array['status','void_reason','voided_by','voided_at','updated_at']) then
    raise exception 'financial transactions are immutable (void and replace instead)';
  end if;
  if new.status is distinct from old.status
     and (old.status, new.status) not in (('pending','paid'), ('paid','voided'), ('pending','voided')) then
    raise exception 'invalid financial transition % -> %', old.status, new.status;
  end if;
  return new;
end;
$$;
create trigger ft_guard before update or delete on public.financial_transactions for each row execute function private.ft_guard();
create trigger ft_no_truncate before truncate on public.financial_transactions for each statement execute function private.append_only();

-- RLS: só o proprietário lê a tabela; o barbeiro usa public.my_received_payments (sem descrição/notas).
grant select on public.financial_transactions to authenticated;
create policy ft_select_owner on public.financial_transactions for select to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner'));

create or replace function private.appointment_net_paid(p_appointment_id uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case t.type when 'income' then t.amount when 'refund' then -t.amount else 0 end), 0)
    from public.financial_transactions t where t.appointment_id = p_appointment_id and t.status = 'paid';
$$;
revoke all on function private.appointment_net_paid(uuid) from public, anon, authenticated;

-- Registra pagamento (integral ou parcial) de atendimento CONCLUÍDO, idempotente, sem exceder o valor devido.
create or replace function public.register_appointment_payment(
  p_appointment_id uuid, p_amount numeric, p_method_id uuid, p_idempotency_key text,
  p_received_at timestamptz default now(), p_description text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_a public.appointments%rowtype; v_existing public.financial_transactions%rowtype; v_id uuid;
begin
  select * into v_a from public.appointments where id = p_appointment_id for update;
  if not found or not private.has_barbershop_role(v_a.barbershop_id, 'owner') then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.assert_operational(v_a.barbershop_id);
  select * into v_existing from public.financial_transactions where barbershop_id = v_a.barbershop_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.appointment_id = p_appointment_id and v_existing.amount = p_amount and v_existing.type = 'income' then return v_existing.id; end if;
    raise exception 'idempotency_conflict' using errcode = 'BF409';
  end if;
  if v_a.status <> 'completed' then raise exception 'appointment_not_completed' using errcode = 'BF420'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount' using errcode = '22023'; end if;
  if not exists (select 1 from public.payment_methods m where m.barbershop_id = v_a.barbershop_id and m.id = p_method_id and m.active) then
    raise exception 'invalid_payment_method' using errcode = '22023';
  end if;
  if private.appointment_net_paid(v_a.id) + p_amount > v_a.price_snapshot then raise exception 'overpayment' using errcode = 'BF420'; end if;
  insert into public.financial_transactions (barbershop_id, appointment_id, professional_id, payment_method_id, type, status, amount,
                                             description, received_at, idempotency_key, created_by)
  values (v_a.barbershop_id, v_a.id, v_a.professional_id, p_method_id, 'income', 'paid', round(p_amount, 2),
          nullif(btrim(p_description), ''), coalesce(p_received_at, now()), p_idempotency_key, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.register_appointment_payment(uuid, numeric, uuid, text, timestamptz, text) from public, anon;
grant execute on function public.register_appointment_payment(uuid, numeric, uuid, text, timestamptz, text) to authenticated;

-- BF-021: anula o original (permanece no banco) com motivo e cria o lançamento corrigido.
create or replace function public.void_and_replace_payment(
  p_transaction_id uuid, p_reason text, p_new_amount numeric, p_new_method_id uuid, p_new_received_at timestamptz, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_t public.financial_transactions%rowtype; v_a public.appointments%rowtype; v_id uuid;
begin
  select * into v_t from public.financial_transactions where id = p_transaction_id;
  if not found or not private.has_barbershop_role(v_t.barbershop_id, 'owner') then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.assert_operational(v_t.barbershop_id);
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = '22023'; end if;
  select * into v_a from public.appointments where id = v_t.appointment_id for update;
  select * into v_t from public.financial_transactions where id = p_transaction_id for update;
  if v_t.type <> 'income' or v_t.status <> 'paid' then raise exception 'invalid_state' using errcode = 'BF409'; end if;
  if exists (select 1 from public.financial_transactions r where r.reverses_transaction_id = v_t.id and r.status = 'paid') then
    raise exception 'has_refunds' using errcode = 'BF409';
  end if;
  if p_new_amount is null or p_new_amount <= 0 then raise exception 'invalid_amount' using errcode = '22023'; end if;
  if not exists (select 1 from public.payment_methods m where m.barbershop_id = v_t.barbershop_id and m.id = p_new_method_id and m.active) then
    raise exception 'invalid_payment_method' using errcode = '22023';
  end if;
  update public.financial_transactions
     set status = 'voided', void_reason = btrim(p_reason), voided_by = (select auth.uid()), voided_at = now()
   where id = v_t.id;
  if private.appointment_net_paid(v_a.id) + p_new_amount > v_a.price_snapshot then raise exception 'overpayment' using errcode = 'BF420'; end if;
  insert into public.financial_transactions (barbershop_id, appointment_id, professional_id, payment_method_id, type, status, amount,
                                             received_at, idempotency_key, replaces_transaction_id, description, created_by)
  values (v_t.barbershop_id, v_t.appointment_id, v_t.professional_id, p_new_method_id, 'income', 'paid', round(p_new_amount, 2),
          coalesce(p_new_received_at, now()), p_idempotency_key, v_t.id, 'correction: ' || btrim(p_reason), (select auth.uid()))
  returning id into v_id;
  perform private.write_audit_log(v_t.barbershop_id, 'user', 'financial_transactions.void_and_replace', 'financial_transactions', v_t.id,
          jsonb_build_object('amount', v_t.amount, 'payment_method_id', v_t.payment_method_id, 'received_at', v_t.received_at),
          jsonb_build_object('replacement_id', v_id, 'amount', p_new_amount, 'payment_method_id', p_new_method_id), btrim(p_reason), 'function');
  return v_id;
end;
$$;
revoke all on function public.void_and_replace_payment(uuid, text, numeric, uuid, timestamptz, text) from public, anon;
grant execute on function public.void_and_replace_payment(uuid, text, numeric, uuid, timestamptz, text) to authenticated;

-- Estorno de dinheiro devolvido: novo lançamento ligado ao original; limite = ainda não estornado (PE-14 provisório).
create or replace function public.register_refund(p_original_id uuid, p_amount numeric, p_reason text, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_o public.financial_transactions%rowtype; v_existing public.financial_transactions%rowtype; v_refunded numeric; v_id uuid;
begin
  select * into v_o from public.financial_transactions where id = p_original_id for update;
  if not found or not private.has_barbershop_role(v_o.barbershop_id, 'owner') then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.assert_operational(v_o.barbershop_id);
  select * into v_existing from public.financial_transactions where barbershop_id = v_o.barbershop_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.reverses_transaction_id = p_original_id and v_existing.amount = p_amount then return v_existing.id; end if;
    raise exception 'idempotency_conflict' using errcode = 'BF409';
  end if;
  if v_o.type <> 'income' or v_o.status <> 'paid' then raise exception 'invalid_state' using errcode = 'BF409'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 or p_amount is null or p_amount <= 0 then raise exception 'invalid_input' using errcode = '22023'; end if;
  select coalesce(sum(r.amount), 0) into v_refunded from public.financial_transactions r where r.reverses_transaction_id = v_o.id and r.status = 'paid';
  if v_refunded + p_amount > v_o.amount then raise exception 'refund_exceeds_payment' using errcode = 'BF420'; end if;
  insert into public.financial_transactions (barbershop_id, appointment_id, professional_id, payment_method_id, type, status, amount,
                                             received_at, idempotency_key, reverses_transaction_id, description, created_by)
  values (v_o.barbershop_id, v_o.appointment_id, v_o.professional_id, v_o.payment_method_id, 'refund', 'paid', round(p_amount, 2),
          now(), p_idempotency_key, v_o.id, btrim(p_reason), (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.register_refund(uuid, numeric, text, text) from public, anon;
grant execute on function public.register_refund(uuid, numeric, text, text) to authenticated;

-- Barbeiro: valores recebidos dos PRÓPRIOS atendimentos (sem descrição). Proprietário: todos.
create or replace function public.my_received_payments(p_barbershop_id uuid, p_from timestamptz, p_to timestamptz)
returns table (transaction_id uuid, appointment_id uuid, received_at timestamptz, type text, status text, amount numeric)
language sql stable security definer set search_path = '' as $$
  select t.id, t.appointment_id, t.received_at, t.type, t.status, t.amount
    from public.financial_transactions t
   where t.barbershop_id = p_barbershop_id and t.received_at >= p_from and t.received_at < p_to
     and (private.has_barbershop_role(p_barbershop_id, 'owner') or private.is_own_professional(p_barbershop_id, t.professional_id))
   order by t.received_at desc;
$$;
revoke all on function public.my_received_payments(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.my_received_payments(uuid, timestamptz, timestamptz) to authenticated;

create or replace function public.appointment_payment_balance(p_appointment_id uuid)
returns table (price numeric, paid numeric, balance numeric)
language sql stable security definer set search_path = '' as $$
  select a.price_snapshot, private.appointment_net_paid(a.id), a.price_snapshot - private.appointment_net_paid(a.id)
    from public.appointments a
   where a.id = p_appointment_id and private.can_manage_appointment(a.barbershop_id, a.professional_id);
$$;
revoke all on function public.appointment_payment_balance(uuid) from public, anon;
grant execute on function public.appointment_payment_balance(uuid) to authenticated;

-- Sinalização ao proprietário: concluídos com saldo em aberto (dia local da barbearia já encerrado ou não).
create or replace function public.unsettled_appointments(p_barbershop_id uuid)
returns table (appointment_id uuid, starts_at timestamptz, customer_name text, price numeric, paid numeric, balance numeric, same_day_passed boolean)
language sql stable security definer set search_path = '' as $$
  select a.id, a.starts_at, a.customer_name_snapshot, a.price_snapshot, private.appointment_net_paid(a.id),
         a.price_snapshot - private.appointment_net_paid(a.id),
         (a.starts_at at time zone b.timezone)::date < (now() at time zone b.timezone)::date
    from public.appointments a join public.barbershops b on b.id = a.barbershop_id
   where a.barbershop_id = p_barbershop_id and a.status = 'completed'
     and private.has_barbershop_role(p_barbershop_id, 'owner')
     and a.price_snapshot > private.appointment_net_paid(a.id)
   order by a.starts_at;
$$;
revoke all on function public.unsettled_appointments(uuid) from public, anon;
grant execute on function public.unsettled_appointments(uuid) to authenticated;

-- ---------- despesas ----------
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete restrict,
  payment_method_id uuid,
  category text not null check (char_length(btrim(category)) between 2 and 60),
  description text check (description is null or char_length(description) <= 500),
  amount numeric(12,2) not null check (amount > 0),
  expense_date date not null,
  status text not null default 'active' check (status in ('active','voided')),
  void_reason text,
  voided_by uuid,
  voided_at timestamptz,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expenses_method_fk foreign key (barbershop_id, payment_method_id) references public.payment_methods (barbershop_id, id) on delete restrict,
  constraint expenses_void_consistency check ((status = 'voided') = (voided_at is not null))
);
alter table public.expenses enable row level security;
revoke all on table public.expenses from anon, authenticated;
create index expenses_date_idx on public.expenses (barbershop_id, expense_date);
create trigger expenses_set_updated_at before update on public.expenses for each row execute function private.set_updated_at();
create trigger expenses_keys before update on public.expenses for each row execute function private.catalog_keys_guard('barbershop_id','created_by');
create trigger expenses_audit after insert or update on public.expenses for each row execute function private.audit_row_change();
create trigger expenses_no_delete before delete on public.expenses for each row execute function private.append_only();

grant select on public.expenses to authenticated;
grant update (category, description, amount, expense_date, payment_method_id) on public.expenses to authenticated;
create policy expenses_select on public.expenses for select to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') or created_by = (select auth.uid()));
create policy expenses_update on public.expenses for update to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') and status = 'active' and private.is_subscription_operational(barbershop_id))
  with check (private.has_barbershop_role(barbershop_id, 'owner'));

create or replace function public.register_expense(p_barbershop_id uuid, p_category text, p_amount numeric, p_expense_date date,
                                                   p_description text default null, p_method_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.is_active_member(p_barbershop_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.assert_operational(p_barbershop_id);
  insert into public.expenses (barbershop_id, category, amount, expense_date, description, payment_method_id, created_by)
  values (p_barbershop_id, btrim(p_category), round(p_amount, 2), p_expense_date, nullif(btrim(p_description), ''), p_method_id, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.register_expense(uuid, text, numeric, date, text, uuid) from public, anon;
grant execute on function public.register_expense(uuid, text, numeric, date, text, uuid) to authenticated;

create or replace function public.void_expense(p_expense_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_e public.expenses%rowtype;
begin
  select * into v_e from public.expenses where id = p_expense_id for update;
  if not found or not private.has_barbershop_role(v_e.barbershop_id, 'owner') then raise exception 'forbidden' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = '22023'; end if;
  update public.expenses set status = 'voided', void_reason = btrim(p_reason), voided_by = (select auth.uid()), voided_at = now()
   where id = v_e.id and status = 'active';
end;
$$;
revoke all on function public.void_expense(uuid, text) from public, anon;
grant execute on function public.void_expense(uuid, text) to authenticated;

create or replace function public.financial_report(p_barbershop_id uuid, p_from timestamptz, p_to timestamptz)
returns table (income_total numeric, refunds_total numeric, expenses_total numeric, result numeric)
language sql stable security definer set search_path = '' as $$
  with t as (
    select coalesce(sum(case type when 'income' then amount end), 0) as inc, coalesce(sum(case type when 'refund' then amount end), 0) as ref
      from public.financial_transactions where barbershop_id = p_barbershop_id and status = 'paid' and received_at >= p_from and received_at < p_to),
  e as (select coalesce(sum(amount), 0) as exp from public.expenses
         where barbershop_id = p_barbershop_id and status = 'active' and expense_date >= (p_from)::date and expense_date < (p_to)::date)
  select t.inc, t.ref, e.exp, t.inc - t.ref - e.exp from t, e where private.has_barbershop_role(p_barbershop_id, 'owner');
$$;
revoke all on function public.financial_report(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.financial_report(uuid, timestamptz, timestamptz) to authenticated;

-- ---------- comissões ----------
create table public.commission_rules (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  professional_id uuid not null,
  service_id uuid,                                   -- nulo = regra padrão do profissional
  kind text not null check (kind in ('percent','fixed')),
  value numeric(12,2) not null check (value >= 0),
  valid_from timestamptz not null default now(),
  valid_to timestamptz,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint cr_professional_fk foreign key (barbershop_id, professional_id) references public.professionals (barbershop_id, id) on delete restrict,
  constraint cr_service_fk foreign key (barbershop_id, service_id) references public.services (barbershop_id, id) on delete restrict,
  constraint cr_percent_max check (kind <> 'percent' or value <= 100),
  constraint cr_period check (valid_to is null or valid_to > valid_from),
  constraint cr_no_overlap exclude using gist (
    professional_id with =,
    (coalesce(service_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
    tstzrange(valid_from, valid_to) with &&)
);
alter table public.commission_rules enable row level security;
revoke all on table public.commission_rules from anon, authenticated;
create trigger cr_audit after insert or update on public.commission_rules for each row execute function private.audit_row_change();
create or replace function private.cr_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'commission rules cannot be deleted'; end if;
  if (to_jsonb(new) - 'valid_to') is distinct from (to_jsonb(old) - 'valid_to') or old.valid_to is not null then
    raise exception 'commission rules are immutable (create a new rule)';
  end if;
  return new;
end;
$$;
create trigger cr_guard before update or delete on public.commission_rules for each row execute function private.cr_guard();
grant select on public.commission_rules to authenticated;
create policy cr_select on public.commission_rules for select to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') or private.is_own_professional(barbershop_id, professional_id));

create or replace function public.set_commission_rule(p_barbershop_id uuid, p_professional_id uuid, p_service_id uuid, p_kind text, p_value numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.has_barbershop_role(p_barbershop_id, 'owner') then raise exception 'forbidden' using errcode = '42501'; end if;
  perform private.assert_operational(p_barbershop_id);
  update public.commission_rules set valid_to = now()
   where professional_id = p_professional_id and barbershop_id = p_barbershop_id
     and coalesce(service_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(p_service_id, '00000000-0000-0000-0000-000000000000'::uuid)
     and valid_to is null;
  insert into public.commission_rules (barbershop_id, professional_id, service_id, kind, value, valid_from, created_by)
  values (p_barbershop_id, p_professional_id, p_service_id, p_kind, p_value, now(), (select auth.uid())) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.set_commission_rule(uuid, uuid, uuid, text, numeric) from public, anon;
grant execute on function public.set_commission_rule(uuid, uuid, uuid, text, numeric) to authenticated;

create table public.commission_entries (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  appointment_id uuid not null,
  transaction_id uuid not null,
  professional_id uuid not null,
  rule_id uuid references public.commission_rules (id) on delete restrict,
  kind_snapshot text not null,
  value_snapshot numeric(12,2) not null,
  base_amount numeric(12,2) not null,
  amount numeric(12,2) not null,                     -- negativo = estorno/anulação
  reverses_entry_id uuid references public.commission_entries (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint ce_appointment_fk foreign key (barbershop_id, appointment_id) references public.appointments (barbershop_id, id) on delete restrict,
  constraint ce_transaction_fk foreign key (barbershop_id, transaction_id) references public.financial_transactions (barbershop_id, id) on delete restrict,
  constraint ce_professional_fk foreign key (barbershop_id, professional_id) references public.professionals (barbershop_id, id) on delete restrict
);
alter table public.commission_entries enable row level security;
revoke all on table public.commission_entries from anon, authenticated;
create index ce_professional_idx on public.commission_entries (professional_id, created_at);
create index ce_transaction_idx on public.commission_entries (transaction_id);
create trigger ce_append_only before update or delete on public.commission_entries for each row execute function private.append_only();
create trigger ce_audit after insert on public.commission_entries for each row execute function private.audit_row_change();
grant select on public.commission_entries to authenticated;
create policy ce_select on public.commission_entries for select to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') or private.is_own_professional(barbershop_id, professional_id));

create or replace function private.effective_commission_rule(p_barbershop uuid, p_professional uuid, p_service uuid, p_at timestamptz)
returns public.commission_rules language sql stable security definer set search_path = '' as $$
  select r.* from public.commission_rules r
   where r.barbershop_id = p_barbershop and r.professional_id = p_professional and (r.service_id = p_service or r.service_id is null)
     and r.valid_from <= p_at and (r.valid_to is null or r.valid_to > p_at)
   order by (r.service_id is null) limit 1;
$$;
revoke all on function private.effective_commission_rule(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;

create or replace function private.commission_on_transaction()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_a public.appointments%rowtype; v_rule public.commission_rules; v_amount numeric; v_orig public.financial_transactions%rowtype; v_e public.commission_entries%rowtype;
begin
  if tg_op = 'INSERT' and new.status = 'paid' then
    if new.type = 'income' then
      select * into v_a from public.appointments where id = new.appointment_id;
      v_rule := private.effective_commission_rule(new.barbershop_id, v_a.professional_id, v_a.service_id, v_a.starts_at);
      if v_rule.id is not null then
        v_amount := case v_rule.kind when 'percent' then round(new.amount * v_rule.value / 100, 2)
                    else round(v_rule.value * new.amount / nullif(v_a.price_snapshot, 0), 2) end;
        insert into public.commission_entries (barbershop_id, appointment_id, transaction_id, professional_id, rule_id, kind_snapshot, value_snapshot, base_amount, amount)
        values (new.barbershop_id, v_a.id, new.id, v_a.professional_id, v_rule.id, v_rule.kind, v_rule.value, new.amount, coalesce(v_amount, 0));
      end if;
    elsif new.type = 'refund' then
      select * into v_orig from public.financial_transactions where id = new.reverses_transaction_id;
      for v_e in select * from public.commission_entries where transaction_id = v_orig.id and amount > 0 loop
        insert into public.commission_entries (barbershop_id, appointment_id, transaction_id, professional_id, rule_id, kind_snapshot, value_snapshot, base_amount, amount, reverses_entry_id)
        values (v_e.barbershop_id, v_e.appointment_id, new.id, v_e.professional_id, v_e.rule_id, v_e.kind_snapshot, v_e.value_snapshot,
                new.amount, -round(v_e.amount * new.amount / v_orig.amount, 2), v_e.id);
      end loop;
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'voided' and old.status <> 'voided' then
    for v_e in select * from public.commission_entries e where e.transaction_id = new.id and e.amount > 0
                 and not exists (select 1 from public.commission_entries x where x.reverses_entry_id = e.id) loop
      insert into public.commission_entries (barbershop_id, appointment_id, transaction_id, professional_id, rule_id, kind_snapshot, value_snapshot, base_amount, amount, reverses_entry_id)
      values (v_e.barbershop_id, v_e.appointment_id, new.id, v_e.professional_id, v_e.rule_id, v_e.kind_snapshot, v_e.value_snapshot, v_e.base_amount, -v_e.amount, v_e.id);
    end loop;
  end if;
  return null;
end;
$$;
revoke all on function private.commission_on_transaction() from public, anon, authenticated;
create trigger ft_commission after insert or update of status on public.financial_transactions
  for each row execute function private.commission_on_transaction();

-- Gerada x pendente (estimativa sobre saldo ainda não recebido de concluídos).
create or replace function public.commission_summary(p_barbershop_id uuid, p_professional_id uuid, p_from timestamptz, p_to timestamptz)
returns table (generated numeric, pending_estimate numeric)
language sql stable security definer set search_path = '' as $$
  select
    (select coalesce(sum(e.amount), 0) from public.commission_entries e
      where e.barbershop_id = p_barbershop_id and e.professional_id = p_professional_id and e.created_at >= p_from and e.created_at < p_to),
    (select coalesce(sum(case r.kind when 'percent' then round((a.price_snapshot - p.paid) * r.value / 100, 2)
                              else round(r.value * (a.price_snapshot - p.paid) / nullif(a.price_snapshot, 0), 2) end), 0)
       from public.appointments a
       cross join lateral private.effective_commission_rule(a.barbershop_id, a.professional_id, a.service_id, a.starts_at) r
       cross join lateral (select private.appointment_net_paid(a.id) as paid) p
      where a.barbershop_id = p_barbershop_id and a.professional_id = p_professional_id and a.status = 'completed'
        and a.starts_at >= p_from and a.starts_at < p_to and r.id is not null and a.price_snapshot > p.paid)
  where private.has_barbershop_role(p_barbershop_id, 'owner') or private.is_own_professional(p_barbershop_id, p_professional_id);
$$;
revoke all on function public.commission_summary(uuid, uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.commission_summary(uuid, uuid, timestamptz, timestamptz) to authenticated;

-- ---------- create_barbershop: agora também cria as formas de pagamento iniciais ----------
create or replace function public.create_barbershop(p_name text, p_slug text, p_timezone text default 'America/Sao_Paulo')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  c_max_owned constant int := 3;  -- provisório (PE-19)
begin
  if v_uid is null then raise exception 'authentication required' using errcode = '28000'; end if;
  if not exists (select 1 from public.profiles where id = v_uid) then raise exception 'profile not found' using errcode = '23503'; end if;
  if (select count(*) from public.memberships m where m.user_id = v_uid and m.role = 'owner') >= c_max_owned then
    raise exception 'barbershop_limit_reached';
  end if;
  begin
    insert into public.barbershops (owner_id, name, slug, timezone)
    values (v_uid, btrim(p_name), lower(btrim(p_slug)), coalesce(p_timezone, 'America/Sao_Paulo')) returning id into v_id;
  exception when unique_violation then
    raise exception 'slug_unavailable' using errcode = '23505';
  end;
  insert into public.memberships (barbershop_id, user_id, role, status, joined_at) values (v_id, v_uid, 'owner', 'active', now());
  insert into public.barbershop_settings (barbershop_id) values (v_id);
  insert into public.payment_methods (barbershop_id, name) values (v_id, 'Pix'), (v_id, 'Dinheiro'), (v_id, 'Débito'), (v_id, 'Crédito');
  perform private.start_barbershop_trial(v_id);
  return v_id;
end;
$$;
revoke all on function public.create_barbershop(text, text, text) from public, anon;
grant execute on function public.create_barbershop(text, text, text) to authenticated;
