-- BarberFlow: fundação do financeiro avançado (ERP).
-- Esta migration cria o modelo de dados. Escritas serão expostas por RPCs
-- validadas em etapas posteriores; nenhuma escrita direta é concedida à API.

create table public.financial_accounts (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 2 and 80),
  account_type text not null check (account_type in ('cash','bank','digital')),
  opening_balance numeric(14,2) not null default 0,
  opening_balance_date date not null default current_date,
  active boolean not null default true,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_accounts_shop_id_key unique (barbershop_id,id)
);
alter table public.financial_accounts enable row level security;
revoke all on public.financial_accounts from anon, authenticated;
grant select on public.financial_accounts to authenticated;
create policy financial_accounts_select_owner on public.financial_accounts
  for select to authenticated using (private.has_barbershop_role(barbershop_id,'owner'));
create unique index financial_accounts_name_key on public.financial_accounts(barbershop_id,lower(name));
create trigger financial_accounts_updated_at before update on public.financial_accounts
  for each row execute function private.set_updated_at();
create trigger financial_accounts_audit after insert or update on public.financial_accounts
  for each row execute function private.audit_row_change();

create table public.financial_categories (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete restrict,
  kind text not null check (kind in ('income','expense')),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  active boolean not null default true,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_categories_shop_id_key unique (barbershop_id,id)
);
alter table public.financial_categories enable row level security;
revoke all on public.financial_categories from anon, authenticated;
grant select on public.financial_categories to authenticated;
create policy financial_categories_select_owner on public.financial_categories
  for select to authenticated using (private.has_barbershop_role(barbershop_id,'owner'));
create unique index financial_categories_name_key on public.financial_categories(barbershop_id,kind,lower(name));
create trigger financial_categories_updated_at before update on public.financial_categories
  for each row execute function private.set_updated_at();
create trigger financial_categories_audit after insert or update on public.financial_categories
  for each row execute function private.audit_row_change();

create table public.financial_suppliers (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  document text,
  email text,
  phone text,
  notes text check (notes is null or char_length(notes) <= 1000),
  active boolean not null default true,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_suppliers_shop_id_key unique (barbershop_id,id)
);
alter table public.financial_suppliers enable row level security;
revoke all on public.financial_suppliers from anon, authenticated;
grant select on public.financial_suppliers to authenticated;
create policy financial_suppliers_select_owner on public.financial_suppliers
  for select to authenticated using (private.has_barbershop_role(barbershop_id,'owner'));
create index financial_suppliers_name_idx on public.financial_suppliers(barbershop_id,lower(name));
create trigger financial_suppliers_updated_at before update on public.financial_suppliers
  for each row execute function private.set_updated_at();
create trigger financial_suppliers_audit after insert or update on public.financial_suppliers
  for each row execute function private.audit_row_change();

create table public.financial_payables (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  supplier_id uuid,
  category_id uuid,
  description text not null check (char_length(btrim(description)) between 2 and 500),
  amount numeric(14,2) not null check (amount > 0),
  paid_amount numeric(14,2) not null default 0 check (paid_amount >= 0 and paid_amount <= amount),
  competence_date date not null,
  due_date date not null,
  status text not null default 'open' check (status in ('open','partial','paid','cancelled')),
  recurring_group_id uuid,
  notes text check (notes is null or char_length(notes) <= 1000),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_payables_shop_id_key unique (barbershop_id,id),
  constraint financial_payables_supplier_fk foreign key (barbershop_id,supplier_id)
    references public.financial_suppliers(barbershop_id,id) on delete restrict,
  constraint financial_payables_category_fk foreign key (barbershop_id,category_id)
    references public.financial_categories(barbershop_id,id) on delete restrict,
  constraint financial_payables_status_amount check (
    (status = 'open' and paid_amount = 0) or
    (status = 'partial' and paid_amount > 0 and paid_amount < amount) or
    (status = 'paid' and paid_amount = amount) or status = 'cancelled'
  )
);
alter table public.financial_payables enable row level security;
revoke all on public.financial_payables from anon, authenticated;
grant select on public.financial_payables to authenticated;
create policy financial_payables_select_owner on public.financial_payables
  for select to authenticated using (private.has_barbershop_role(barbershop_id,'owner'));
create index financial_payables_due_idx on public.financial_payables(barbershop_id,due_date)
  where status in ('open','partial');
create trigger financial_payables_updated_at before update on public.financial_payables
  for each row execute function private.set_updated_at();
create trigger financial_payables_audit after insert or update on public.financial_payables
  for each row execute function private.audit_row_change();

create table public.financial_receivables (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  customer_id uuid,
  customer_name_snapshot text,
  category_id uuid,
  description text not null check (char_length(btrim(description)) between 2 and 500),
  amount numeric(14,2) not null check (amount > 0),
  received_amount numeric(14,2) not null default 0 check (received_amount >= 0 and received_amount <= amount),
  competence_date date not null,
  due_date date not null,
  status text not null default 'open' check (status in ('open','partial','received','cancelled')),
  recurring_group_id uuid,
  notes text check (notes is null or char_length(notes) <= 1000),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_receivables_shop_id_key unique (barbershop_id,id),
  constraint financial_receivables_category_fk foreign key (barbershop_id,category_id)
    references public.financial_categories(barbershop_id,id) on delete restrict,
  constraint financial_receivables_status_amount check (
    (status = 'open' and received_amount = 0) or
    (status = 'partial' and received_amount > 0 and received_amount < amount) or
    (status = 'received' and received_amount = amount) or status = 'cancelled'
  )
);
alter table public.financial_receivables enable row level security;
revoke all on public.financial_receivables from anon, authenticated;
grant select on public.financial_receivables to authenticated;
create policy financial_receivables_select_owner on public.financial_receivables
  for select to authenticated using (private.has_barbershop_role(barbershop_id,'owner'));
create index financial_receivables_due_idx on public.financial_receivables(barbershop_id,due_date)
  where status in ('open','partial');
create trigger financial_receivables_updated_at before update on public.financial_receivables
  for each row execute function private.set_updated_at();
create trigger financial_receivables_audit after insert or update on public.financial_receivables
  for each row execute function private.audit_row_change();

-- Livro-caixa append-only. Cada baixa, recebimento, estorno ou transferência
-- será representado por movimento rastreável; transferências geram duas pernas.
create table public.financial_cash_movements (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  account_id uuid not null,
  category_id uuid,
  payable_id uuid,
  receivable_id uuid,
  transfer_group_id uuid,
  direction text not null check (direction in ('in','out')),
  movement_kind text not null check (movement_kind in ('income','expense','refund','payable_payment','receivable_payment','transfer','adjustment')),
  amount numeric(14,2) not null check (amount > 0),
  occurred_at timestamptz not null,
  description text check (description is null or char_length(description) <= 500),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 120),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint financial_cash_movements_shop_id_key unique (barbershop_id,id),
  constraint financial_cash_movements_account_fk foreign key (barbershop_id,account_id)
    references public.financial_accounts(barbershop_id,id) on delete restrict,
  constraint financial_cash_movements_category_fk foreign key (barbershop_id,category_id)
    references public.financial_categories(barbershop_id,id) on delete restrict,
  constraint financial_cash_movements_payable_fk foreign key (barbershop_id,payable_id)
    references public.financial_payables(barbershop_id,id) on delete restrict,
  constraint financial_cash_movements_receivable_fk foreign key (barbershop_id,receivable_id)
    references public.financial_receivables(barbershop_id,id) on delete restrict,
  constraint financial_cash_movements_origin_check check (
    (movement_kind in ('income','receivable_payment') and direction = 'in') or
    (movement_kind in ('expense','refund','payable_payment') and direction = 'out') or
    movement_kind in ('transfer','adjustment')
  ),
  constraint financial_cash_movements_payable_check check (payable_id is null or (movement_kind = 'payable_payment' and direction = 'out')),
  constraint financial_cash_movements_receivable_check check (receivable_id is null or (movement_kind = 'receivable_payment' and direction = 'in'))
);
alter table public.financial_cash_movements enable row level security;
revoke all on public.financial_cash_movements from anon, authenticated;
grant select on public.financial_cash_movements to authenticated;
create policy financial_cash_movements_select_owner on public.financial_cash_movements
  for select to authenticated using (private.has_barbershop_role(barbershop_id,'owner'));
create unique index financial_cash_movements_idempotency_key
  on public.financial_cash_movements(barbershop_id,idempotency_key);
create index financial_cash_movements_account_date_idx
  on public.financial_cash_movements(barbershop_id,account_id,occurred_at desc);
create trigger financial_cash_movements_append_only before update or delete on public.financial_cash_movements
  for each row execute function private.append_only();
create trigger financial_cash_movements_no_truncate before truncate on public.financial_cash_movements
  for each statement execute function private.append_only();
create trigger financial_cash_movements_audit after insert on public.financial_cash_movements
  for each row execute function private.audit_row_change();

-- Cada barbearia começa com um caixa físico principal. A conta é criada
-- automaticamente para novas lojas e também para lojas já existentes.
create or replace function private.create_default_financial_account()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.financial_accounts (barbershop_id,name,account_type,created_by)
  values (new.id,'Caixa principal','cash',new.owner_id)
  on conflict (barbershop_id,(lower(name))) do nothing;
  return new;
end;
$$;
revoke all on function private.create_default_financial_account() from public, anon, authenticated;
create trigger barbershops_default_financial_account
  after insert on public.barbershops for each row
  execute function private.create_default_financial_account();

insert into public.financial_accounts (barbershop_id,name,account_type,created_by)
select b.id,'Caixa principal','cash',b.owner_id
from public.barbershops b
where not exists (
  select 1 from public.financial_accounts a
  where a.barbershop_id = b.id and lower(a.name) = lower('Caixa principal')
);
