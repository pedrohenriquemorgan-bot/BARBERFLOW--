-- Operações transacionais do financeiro avançado.
-- Todas as escritas passam por RPCs SECURITY DEFINER com autorização do proprietário.

create or replace function public.financial_create_account(
  p_barbershop_id uuid, p_name text, p_account_type text,
  p_opening_balance numeric default 0, p_opening_balance_date date default current_date
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not private.has_barbershop_role(p_barbershop_id,'owner') then
    raise exception 'forbidden' using errcode='42501';
  end if;
  perform private.assert_operational(p_barbershop_id);
  if p_name is null or char_length(btrim(p_name)) not between 2 and 80
     or p_account_type not in ('cash','bank','digital')
     or p_opening_balance is null or abs(p_opening_balance) > 999999999999.99
     or p_opening_balance_date is null then
    raise exception 'invalid_input' using errcode='22023';
  end if;
  insert into public.financial_accounts(barbershop_id,name,account_type,opening_balance,opening_balance_date,created_by)
  values(p_barbershop_id,btrim(p_name),p_account_type,round(p_opening_balance,2),p_opening_balance_date,(select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.financial_create_account(uuid,text,text,numeric,date) from public,anon;
grant execute on function public.financial_create_account(uuid,text,text,numeric,date) to authenticated;

create or replace function public.financial_create_category(
  p_barbershop_id uuid, p_kind text, p_name text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not private.has_barbershop_role(p_barbershop_id,'owner') then raise exception 'forbidden' using errcode='42501'; end if;
  perform private.assert_operational(p_barbershop_id);
  if p_kind not in ('income','expense') or p_name is null or char_length(btrim(p_name)) not between 2 and 80 then
    raise exception 'invalid_input' using errcode='22023';
  end if;
  insert into public.financial_categories(barbershop_id,kind,name,created_by)
  values(p_barbershop_id,p_kind,btrim(p_name),(select auth.uid())) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.financial_create_category(uuid,text,text) from public,anon;
grant execute on function public.financial_create_category(uuid,text,text) to authenticated;

create or replace function public.financial_create_supplier(
  p_barbershop_id uuid, p_name text, p_document text default null,
  p_email text default null, p_phone text default null, p_notes text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not private.has_barbershop_role(p_barbershop_id,'owner') then raise exception 'forbidden' using errcode='42501'; end if;
  perform private.assert_operational(p_barbershop_id);
  if p_name is null or char_length(btrim(p_name)) not between 2 and 120
     or char_length(coalesce(p_notes,'')) > 1000 then
    raise exception 'invalid_input' using errcode='22023';
  end if;
  insert into public.financial_suppliers(barbershop_id,name,document,email,phone,notes,created_by)
  values(p_barbershop_id,btrim(p_name),nullif(btrim(p_document),''),nullif(btrim(p_email),''),
         nullif(btrim(p_phone),''),nullif(btrim(p_notes),''),(select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.financial_create_supplier(uuid,text,text,text,text,text) from public,anon;
grant execute on function public.financial_create_supplier(uuid,text,text,text,text,text) to authenticated;

create or replace function public.financial_create_payable(
  p_barbershop_id uuid, p_description text, p_amount numeric,
  p_competence_date date, p_due_date date, p_category_id uuid default null,
  p_supplier_id uuid default null, p_notes text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not private.has_barbershop_role(p_barbershop_id,'owner') then raise exception 'forbidden' using errcode='42501'; end if;
  perform private.assert_operational(p_barbershop_id);
  if p_description is null or char_length(btrim(p_description)) not between 2 and 500
     or p_amount is null or p_amount <= 0 or p_amount > 999999999999.99
     or p_competence_date is null or p_due_date is null
     or char_length(coalesce(p_notes,'')) > 1000 then
    raise exception 'invalid_input' using errcode='22023';
  end if;
  if p_category_id is not null and not exists (
    select 1 from public.financial_categories c
    where c.id=p_category_id and c.barbershop_id=p_barbershop_id and c.kind='expense' and c.active
  ) then raise exception 'invalid_category' using errcode='22023'; end if;
  if p_supplier_id is not null and not exists (
    select 1 from public.financial_suppliers s
    where s.id=p_supplier_id and s.barbershop_id=p_barbershop_id and s.active
  ) then raise exception 'invalid_supplier' using errcode='22023'; end if;
  insert into public.financial_payables(barbershop_id,supplier_id,category_id,description,amount,competence_date,due_date,notes,created_by)
  values(p_barbershop_id,p_supplier_id,p_category_id,btrim(p_description),round(p_amount,2),p_competence_date,p_due_date,
         nullif(btrim(p_notes),''),(select auth.uid())) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.financial_create_payable(uuid,text,numeric,date,date,uuid,uuid,text) from public,anon;
grant execute on function public.financial_create_payable(uuid,text,numeric,date,date,uuid,uuid,text) to authenticated;

create or replace function public.financial_create_receivable(
  p_barbershop_id uuid, p_description text, p_amount numeric,
  p_competence_date date, p_due_date date, p_category_id uuid default null,
  p_customer_id uuid default null, p_customer_name_snapshot text default null, p_notes text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not private.has_barbershop_role(p_barbershop_id,'owner') then raise exception 'forbidden' using errcode='42501'; end if;
  perform private.assert_operational(p_barbershop_id);
  if p_description is null or char_length(btrim(p_description)) not between 2 and 500
     or p_amount is null or p_amount <= 0 or p_amount > 999999999999.99
     or p_competence_date is null or p_due_date is null
     or char_length(coalesce(p_notes,'')) > 1000
     or char_length(coalesce(p_customer_name_snapshot,'')) > 160 then
    raise exception 'invalid_input' using errcode='22023';
  end if;
  if p_category_id is not null and not exists (
    select 1 from public.financial_categories c
    where c.id=p_category_id and c.barbershop_id=p_barbershop_id and c.kind='income' and c.active
  ) then raise exception 'invalid_category' using errcode='22023'; end if;
  if p_customer_id is not null and not exists (
    select 1 from public.customers c where c.id=p_customer_id and c.barbershop_id=p_barbershop_id
  ) then raise exception 'invalid_customer' using errcode='22023'; end if;
  insert into public.financial_receivables(barbershop_id,customer_id,customer_name_snapshot,category_id,description,amount,competence_date,due_date,notes,created_by)
  values(p_barbershop_id,p_customer_id,nullif(btrim(p_customer_name_snapshot),''),p_category_id,btrim(p_description),
         round(p_amount,2),p_competence_date,p_due_date,nullif(btrim(p_notes),''),(select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.financial_create_receivable(uuid,text,numeric,date,date,uuid,uuid,text,text) from public,anon;
grant execute on function public.financial_create_receivable(uuid,text,numeric,date,date,uuid,uuid,text,text) to authenticated;

-- Baixa parcial/total: atualiza o título e registra o movimento no mesmo commit.
-- A chave de idempotência impede duplicação em retry de rede.
create or replace function public.financial_pay_payable(
  p_payable_id uuid, p_account_id uuid, p_amount numeric,
  p_occurred_at timestamptz, p_idempotency_key text, p_description text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_p public.financial_payables%rowtype; v_a public.financial_accounts%rowtype;
  v_existing public.financial_cash_movements%rowtype; v_id uuid; v_remaining numeric;
begin
  select * into v_p from public.financial_payables where id=p_payable_id for update;
  if not found or not private.has_barbershop_role(v_p.barbershop_id,'owner') then raise exception 'forbidden' using errcode='42501'; end if;
  perform private.assert_operational(v_p.barbershop_id);
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 120 then raise exception 'invalid_idempotency_key' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_p.barbershop_id::text||':'||p_idempotency_key,0));
  select * into v_existing from public.financial_cash_movements
   where barbershop_id=v_p.barbershop_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.payable_id=p_payable_id and v_existing.account_id=p_account_id and v_existing.amount=round(p_amount,2) then return v_existing.id; end if;
    raise exception 'idempotency_conflict' using errcode='BF409';
  end if;
  select * into v_a from public.financial_accounts where id=p_account_id and barbershop_id=v_p.barbershop_id and active;
  if not found then raise exception 'invalid_account' using errcode='22023'; end if;
  v_remaining:=v_p.amount-v_p.paid_amount;
  if v_p.status not in ('open','partial') or p_amount is null or p_amount<=0 or round(p_amount,2)>v_remaining
     or p_occurred_at is null then raise exception 'invalid_payment_amount_or_state' using errcode='BF420'; end if;
  update public.financial_payables set paid_amount=paid_amount+round(p_amount,2),
    status=case when paid_amount+round(p_amount,2)=amount then 'paid' else 'partial' end
    where id=p_payable_id;
  insert into public.financial_cash_movements(barbershop_id,account_id,category_id,payable_id,direction,movement_kind,amount,occurred_at,description,idempotency_key,created_by)
  values(v_p.barbershop_id,p_account_id,v_p.category_id,p_payable_id,'out','payable_payment',round(p_amount,2),p_occurred_at,
    nullif(btrim(p_description),''),p_idempotency_key,(select auth.uid())) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.financial_pay_payable(uuid,uuid,numeric,timestamptz,text,text) from public,anon;
grant execute on function public.financial_pay_payable(uuid,uuid,numeric,timestamptz,text,text) to authenticated;

create or replace function public.financial_receive_receivable(
  p_receivable_id uuid, p_account_id uuid, p_amount numeric,
  p_occurred_at timestamptz, p_idempotency_key text, p_description text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_r public.financial_receivables%rowtype; v_a public.financial_accounts%rowtype;
  v_existing public.financial_cash_movements%rowtype; v_id uuid; v_remaining numeric;
begin
  select * into v_r from public.financial_receivables where id=p_receivable_id for update;
  if not found or not private.has_barbershop_role(v_r.barbershop_id,'owner') then raise exception 'forbidden' using errcode='42501'; end if;
  perform private.assert_operational(v_r.barbershop_id);
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 120 then raise exception 'invalid_idempotency_key' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_r.barbershop_id::text||':'||p_idempotency_key,0));
  select * into v_existing from public.financial_cash_movements
   where barbershop_id=v_r.barbershop_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.receivable_id=p_receivable_id and v_existing.account_id=p_account_id and v_existing.amount=round(p_amount,2) then return v_existing.id; end if;
    raise exception 'idempotency_conflict' using errcode='BF409';
  end if;
  select * into v_a from public.financial_accounts where id=p_account_id and barbershop_id=v_r.barbershop_id and active;
  if not found then raise exception 'invalid_account' using errcode='22023'; end if;
  v_remaining:=v_r.amount-v_r.received_amount;
  if v_r.status not in ('open','partial') or p_amount is null or p_amount<=0 or round(p_amount,2)>v_remaining
     or p_occurred_at is null then raise exception 'invalid_receipt_amount_or_state' using errcode='BF420'; end if;
  update public.financial_receivables set received_amount=received_amount+round(p_amount,2),
    status=case when received_amount+round(p_amount,2)=amount then 'received' else 'partial' end
    where id=p_receivable_id;
  insert into public.financial_cash_movements(barbershop_id,account_id,category_id,receivable_id,direction,movement_kind,amount,occurred_at,description,idempotency_key,created_by)
  values(v_r.barbershop_id,p_account_id,v_r.category_id,p_receivable_id,'in','receivable_payment',round(p_amount,2),p_occurred_at,
    nullif(btrim(p_description),''),p_idempotency_key,(select auth.uid())) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.financial_receive_receivable(uuid,uuid,numeric,timestamptz,text,text) from public,anon;
grant execute on function public.financial_receive_receivable(uuid,uuid,numeric,timestamptz,text,text) to authenticated;

create or replace function public.financial_transfer(
  p_barbershop_id uuid, p_from_account_id uuid, p_to_account_id uuid,
  p_amount numeric, p_occurred_at timestamptz, p_idempotency_key text, p_description text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_from public.financial_accounts%rowtype; v_to public.financial_accounts%rowtype;
  v_existing public.financial_cash_movements%rowtype; v_group uuid; v_out_id uuid; v_amount numeric;
begin
  if not private.has_barbershop_role(p_barbershop_id,'owner') then raise exception 'forbidden' using errcode='42501'; end if;
  perform private.assert_operational(p_barbershop_id);
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 110
     or p_amount is null or p_amount<=0 or p_occurred_at is null
     or p_from_account_id=p_to_account_id then raise exception 'invalid_input' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_barbershop_id::text||':'||p_idempotency_key,0));
  v_amount:=round(p_amount,2);
  select * into v_existing from public.financial_cash_movements
   where barbershop_id=p_barbershop_id and idempotency_key=p_idempotency_key||':out';
  if found then
    if v_existing.account_id=p_from_account_id and v_existing.amount=v_amount and v_existing.movement_kind='transfer' then return v_existing.id; end if;
    raise exception 'idempotency_conflict' using errcode='BF409';
  end if;
  select * into v_from from public.financial_accounts where id=p_from_account_id and barbershop_id=p_barbershop_id and active for update;
  if not found then raise exception 'invalid_source_account' using errcode='22023'; end if;
  select * into v_to from public.financial_accounts where id=p_to_account_id and barbershop_id=p_barbershop_id and active for update;
  if not found then raise exception 'invalid_destination_account' using errcode='22023'; end if;
  v_group:=gen_random_uuid();
  insert into public.financial_cash_movements(barbershop_id,account_id,transfer_group_id,direction,movement_kind,amount,occurred_at,description,idempotency_key,created_by)
  values(p_barbershop_id,p_from_account_id,v_group,'out','transfer',v_amount,p_occurred_at,
    coalesce(nullif(btrim(p_description),''),'Transferência enviada'),p_idempotency_key||':out',(select auth.uid()))
  returning id into v_out_id;
  insert into public.financial_cash_movements(barbershop_id,account_id,transfer_group_id,direction,movement_kind,amount,occurred_at,description,idempotency_key,created_by)
  values(p_barbershop_id,p_to_account_id,v_group,'in','transfer',v_amount,p_occurred_at,
    coalesce(nullif(btrim(p_description),''),'Transferência recebida'),p_idempotency_key||':in',(select auth.uid()));
  return v_out_id;
end;
$$;
revoke all on function public.financial_transfer(uuid,uuid,uuid,numeric,timestamptz,text,text) from public,anon;
grant execute on function public.financial_transfer(uuid,uuid,uuid,numeric,timestamptz,text,text) to authenticated;

-- Lançamento manual simples; correções são feitas por movimento compensatório.
create or replace function public.financial_record_movement(
  p_barbershop_id uuid, p_account_id uuid, p_direction text, p_kind text,
  p_amount numeric, p_occurred_at timestamptz, p_idempotency_key text,
  p_category_id uuid default null, p_description text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_a public.financial_accounts%rowtype; v_id uuid; v_existing public.financial_cash_movements%rowtype;
  v_expected_kind text;
begin
  if not private.has_barbershop_role(p_barbershop_id,'owner') then raise exception 'forbidden' using errcode='42501'; end if;
  perform private.assert_operational(p_barbershop_id);
  if p_direction not in ('in','out') or p_kind not in ('income','expense')
     or (p_kind='income' and p_direction<>'in') or (p_kind='expense' and p_direction<>'out')
     or p_amount is null or p_amount<=0 or p_occurred_at is null
     or p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 120 then
    raise exception 'invalid_input' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_barbershop_id::text||':'||p_idempotency_key,0));
  select * into v_existing from public.financial_cash_movements where barbershop_id=p_barbershop_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.account_id=p_account_id and v_existing.direction=p_direction and v_existing.movement_kind=p_kind and v_existing.amount=round(p_amount,2) then return v_existing.id; end if;
    raise exception 'idempotency_conflict' using errcode='BF409';
  end if;
  select * into v_a from public.financial_accounts where id=p_account_id and barbershop_id=p_barbershop_id and active;
  if not found then raise exception 'invalid_account' using errcode='22023'; end if;
  if p_category_id is not null and not exists (
    select 1 from public.financial_categories c where c.id=p_category_id and c.barbershop_id=p_barbershop_id
      and c.kind=case when p_kind='income' then 'income' else 'expense' end and c.active
  ) then raise exception 'invalid_category' using errcode='22023'; end if;
  insert into public.financial_cash_movements(barbershop_id,account_id,category_id,direction,movement_kind,amount,occurred_at,description,idempotency_key,created_by)
  values(p_barbershop_id,p_account_id,p_category_id,p_direction,p_kind,round(p_amount,2),p_occurred_at,
    nullif(btrim(p_description),''),p_idempotency_key,(select auth.uid())) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.financial_record_movement(uuid,uuid,text,text,numeric,timestamptz,text,uuid,text) from public,anon;
grant execute on function public.financial_record_movement(uuid,uuid,text,text,numeric,timestamptz,text,uuid,text) to authenticated;


-- Estorno compensatório de movimento manual. O lançamento original permanece imutável.
alter table public.financial_cash_movements
  add column reverses_movement_id uuid;
alter table public.financial_cash_movements
  add constraint financial_cash_movements_reversal_fk
  foreign key (barbershop_id,reverses_movement_id)
  references public.financial_cash_movements(barbershop_id,id) on delete restrict;
create unique index financial_cash_movements_one_reversal
  on public.financial_cash_movements(barbershop_id,reverses_movement_id)
  where reverses_movement_id is not null;

create or replace function public.financial_reverse_movement(
  p_movement_id uuid, p_reason text, p_occurred_at timestamptz, p_idempotency_key text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare v_original public.financial_cash_movements%rowtype;
  v_existing public.financial_cash_movements%rowtype; v_id uuid;
begin
  select * into v_original from public.financial_cash_movements where id=p_movement_id for update;
  if not found or not private.has_barbershop_role(v_original.barbershop_id,'owner') then
    raise exception 'forbidden' using errcode='42501';
  end if;
  perform private.assert_operational(v_original.barbershop_id);
  if p_reason is null or char_length(btrim(p_reason))<3 or p_occurred_at is null
     or p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 120 then
    raise exception 'invalid_input' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_original.barbershop_id::text||':'||p_idempotency_key,0));
  select * into v_existing from public.financial_cash_movements
   where barbershop_id=v_original.barbershop_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.reverses_movement_id=p_movement_id then return v_existing.id; end if;
    raise exception 'idempotency_conflict' using errcode='BF409';
  end if;
  if v_original.movement_kind not in ('income','expense') then
    raise exception 'movement_not_reversible' using errcode='BF409';
  end if;
  if exists(select 1 from public.financial_cash_movements
    where barbershop_id=v_original.barbershop_id and reverses_movement_id=v_original.id) then
    raise exception 'already_reversed' using errcode='BF409';
  end if;
  insert into public.financial_cash_movements(
    barbershop_id,account_id,direction,movement_kind,amount,occurred_at,description,
    idempotency_key,created_by,reverses_movement_id
  ) values (
    v_original.barbershop_id,v_original.account_id,
    case when v_original.direction='in' then 'out' else 'in' end,
    'adjustment',v_original.amount,p_occurred_at,
    'Estorno: '||btrim(p_reason),p_idempotency_key,(select auth.uid()),v_original.id
  ) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.financial_reverse_movement(uuid,text,timestamptz,text) from public,anon;
grant execute on function public.financial_reverse_movement(uuid,text,timestamptz,text) to authenticated;
