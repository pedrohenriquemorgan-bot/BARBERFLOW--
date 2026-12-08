import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { describeError, parseMoney } from '@/shared/lib/errors';
import { brl } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';

const field = 'block min-h-11 w-full rounded-xl border border-[#484a4b] bg-[#252728] px-3 text-sm text-[#f2f0eb] outline-none focus:border-[#c58a5a]';
const today = () => new Date().toLocaleDateString('en-CA');
const tabs = [
  { id: 'accounts', label: 'Contas' }, { id: 'payables', label: 'A pagar' },
  { id: 'receivables', label: 'A receber' }, { id: 'suppliers', label: 'Fornecedores' },
  { id: 'movements', label: 'Lançamentos' }, { id: 'categories', label: 'Categorias' },
] as const;
type Tab = typeof tabs[number]['id'];

const accountSchema = z.array(z.object({ id: z.string().uuid(), name: z.string(), account_type: z.string(), opening_balance: z.coerce.number(), active: z.boolean() }));
const categorySchema = z.array(z.object({ id: z.string().uuid(), kind: z.enum(['income','expense']), name: z.string(), active: z.boolean() }));
const supplierSchema = z.array(z.object({ id: z.string().uuid(), name: z.string(), phone: z.string().nullable(), email: z.string().nullable(), active: z.boolean() }));
const payableSchema = z.array(z.object({ id: z.string().uuid(), description: z.string(), amount: z.coerce.number(), paid_amount: z.coerce.number(), competence_date: z.string(), due_date: z.string(), status: z.string(), supplier_id: z.string().uuid().nullable() }));
const receivableSchema = z.array(z.object({ id: z.string().uuid(), description: z.string(), amount: z.coerce.number(), received_amount: z.coerce.number(), competence_date: z.string(), due_date: z.string(), status: z.string(), customer_name_snapshot: z.string().nullable() }));
const movementSchema = z.array(z.object({ id: z.string().uuid(), direction: z.string(), movement_kind: z.string(), amount: z.coerce.number(), occurred_at: z.string(), description: z.string().nullable(), account: z.object({ name: z.string() }).nullable().optional() }));

const dateLabel = (value: string) => new Date(value + 'T12:00:00').toLocaleDateString('pt-BR');
const labelStatus = (value: string) => ({ open: 'Em aberto', partial: 'Parcial', paid: 'Pago', received: 'Recebido', cancelled: 'Cancelado' }[value] ?? value);
const inputValue = (value: number) => value.toFixed(2).replace('.', ',');

export function AdvancedFinanceOperations() {
  const { active } = useBarbershops();
  const shopId = active?.barbershop.id ?? '';
  const enabled = Boolean(active && active.membership.role === 'owner');
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('accounts');
  const [errorMessage, setErrorMessage] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountType, setAccountType] = useState('bank');
  const [openingBalance, setOpeningBalance] = useState('0,00');
  const [categoryName, setCategoryName] = useState('');
  const [categoryKind, setCategoryKind] = useState<'income'|'expense'>('expense');
  const [supplierName, setSupplierName] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [supplierEmail, setSupplierEmail] = useState('');
  const [titleDescription, setTitleDescription] = useState('');
  const [titleAmount, setTitleAmount] = useState('');
  const [titleDue, setTitleDue] = useState(today());
  const [titleCompetence, setTitleCompetence] = useState(today());
  const [titleCategory, setTitleCategory] = useState('');
  const [titleSupplier, setTitleSupplier] = useState('');
  const [titleCustomer, setTitleCustomer] = useState('');
  const [paymentTarget, setPaymentTarget] = useState<{ id: string; kind: 'payable'|'receivable'; remaining: number }|null>(null);
  const [paymentAccount, setPaymentAccount] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [movementDirection, setMovementDirection] = useState<'in'|'out'>('in');
  const [movementAccount, setMovementAccount] = useState('');
  const [movementCategory, setMovementCategory] = useState('');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementDescription, setMovementDescription] = useState('');
  const [movementDate, setMovementDate] = useState(today());
  const [transferFrom, setTransferFrom] = useState('');
  const [transferTo, setTransferTo] = useState('');
  const [transferAmount, setTransferAmount] = useState('');

  const accounts = useQuery({ queryKey: ['advanced-finance-accounts-list', shopId], enabled, queryFn: async () => {
    const { data, error } = await supabase.from('financial_accounts').select('id,name,account_type,opening_balance,active').eq('barbershop_id', shopId).order('name');
    if (error) throw error; return accountSchema.parse(data);
  }});
  const categories = useQuery({ queryKey: ['advanced-finance-categories', shopId], enabled, queryFn: async () => {
    const { data, error } = await supabase.from('financial_categories').select('id,kind,name,active').eq('barbershop_id', shopId).eq('active', true).order('name');
    if (error) throw error; return categorySchema.parse(data);
  }});
  const suppliers = useQuery({ queryKey: ['advanced-finance-suppliers', shopId], enabled, queryFn: async () => {
    const { data, error } = await supabase.from('financial_suppliers').select('id,name,phone,email,active').eq('barbershop_id', shopId).eq('active', true).order('name');
    if (error) throw error; return supplierSchema.parse(data);
  }});
  const payables = useQuery({ queryKey: ['advanced-finance-payables-list', shopId], enabled, queryFn: async () => {
    const { data, error } = await supabase.from('financial_payables').select('id,description,amount,paid_amount,competence_date,due_date,status,supplier_id').eq('barbershop_id', shopId).order('due_date').limit(200);
    if (error) throw error; return payableSchema.parse(data);
  }});
  const receivables = useQuery({ queryKey: ['advanced-finance-receivables-list', shopId], enabled, queryFn: async () => {
    const { data, error } = await supabase.from('financial_receivables').select('id,description,amount,received_amount,competence_date,due_date,status,customer_name_snapshot').eq('barbershop_id', shopId).order('due_date').limit(200);
    if (error) throw error; return receivableSchema.parse(data);
  }});
  const movements = useQuery({ queryKey: ['advanced-finance-movements-list', shopId], enabled, queryFn: async () => {
    const { data, error } = await supabase.from('financial_cash_movements').select('id,direction,movement_kind,amount,occurred_at,description,account:financial_accounts(name)').eq('barbershop_id', shopId).order('occurred_at', { ascending: false }).limit(100);
    if (error) throw error; return movementSchema.parse(data);
  }});

  const refresh = async () => {
    await Promise.all([
      'advanced-finance-accounts-list','advanced-finance-categories','advanced-finance-suppliers',
      'advanced-finance-payables-list','advanced-finance-receivables-list','advanced-finance-movements-list',
      'advanced-finance-dashboard','advanced-finance-movements','advanced-finance-payables','advanced-finance-receivables',
    ].map((key) => qc.invalidateQueries({ queryKey: [key, shopId] })));
  };
  const run = useMutation({
    mutationFn: async ({ fn, args }: { fn: string; args: Record<string, unknown> }) => {
      const { data, error } = await supabase.rpc(fn as never, args as never);
      if (error) throw error;
      return data;
    },
    onSuccess: async () => { setErrorMessage(''); await refresh(); },
    onError: (error) => setErrorMessage(describeError(error)),
  });
  const submit = (fn: string, args: Record<string, unknown>) => run.mutate({ fn, args });
  const activeAccounts = accounts.data?.filter((a) => a.active) ?? [];
  const relevantCategories = useMemo(() => (categories.data ?? []).filter((c) => c.kind === (tab === 'receivables' ? 'income' : 'expense')), [categories.data, tab]);
  const openPayables = (payables.data ?? []).filter((x) => ['open','partial'].includes(x.status));
  const openReceivables = (receivables.data ?? []).filter((x) => ['open','partial'].includes(x.status));

  const createTitle = (kind: 'payable'|'receivable') => {
    const amount = parseMoney(titleAmount);
    if (!titleDescription.trim() || amount <= 0) return;
    const common = { p_barbershop_id: shopId, p_description: titleDescription.trim(), p_amount: amount,
      p_competence_date: titleCompetence, p_due_date: titleDue, p_category_id: titleCategory || null };
    if (kind === 'payable') submit('financial_create_payable', { ...common, p_supplier_id: titleSupplier || null });
    else submit('financial_create_receivable', { ...common, p_customer_id: null, p_customer_name_snapshot: titleCustomer.trim() || null });
    setTitleDescription(''); setTitleAmount(''); setTitleCategory(''); setTitleSupplier(''); setTitleCustomer('');
  };
  const settle = () => {
    if (!paymentTarget || !paymentAccount || parseMoney(paymentAmount) <= 0 || parseMoney(paymentAmount) > paymentTarget.remaining) return;
    const common = { p_account_id: paymentAccount, p_amount: parseMoney(paymentAmount), p_occurred_at: new Date().toISOString(), p_idempotency_key: crypto.randomUUID() };
    if (paymentTarget.kind === 'payable') submit('financial_pay_payable', { p_payable_id: paymentTarget.id, ...common });
    else submit('financial_receive_receivable', { p_receivable_id: paymentTarget.id, ...common });
    setPaymentTarget(null); setPaymentAmount(''); setPaymentAccount('');
  };
  const createAccount = () => {
    if (accountName.trim().length < 2) return;
    submit('financial_create_account', { p_barbershop_id: shopId, p_name: accountName.trim(), p_account_type: accountType, p_opening_balance: parseMoney(openingBalance), p_opening_balance_date: today() });
    setAccountName(''); setOpeningBalance('0,00');
  };
  const createCategory = () => {
    if (categoryName.trim().length < 2) return;
    submit('financial_create_category', { p_barbershop_id: shopId, p_kind: categoryKind, p_name: categoryName.trim() });
    setCategoryName('');
  };
  const createSupplier = () => {
    if (supplierName.trim().length < 2) return;
    submit('financial_create_supplier', { p_barbershop_id: shopId, p_name: supplierName.trim(), p_phone: supplierPhone || null, p_email: supplierEmail || null });
    setSupplierName(''); setSupplierPhone(''); setSupplierEmail('');
  };
  const createMovement = () => {
    if (!movementAccount || parseMoney(movementAmount) <= 0 || !movementDescription.trim()) return;
    submit('financial_record_movement', { p_barbershop_id: shopId, p_account_id: movementAccount, p_direction: movementDirection,
      p_kind: movementDirection === 'in' ? 'income' : 'expense', p_amount: parseMoney(movementAmount),
      p_occurred_at: new Date(movementDate + 'T12:00:00').toISOString(), p_idempotency_key: crypto.randomUUID(),
      p_category_id: movementCategory || null, p_description: movementDescription.trim() });
    setMovementAmount(''); setMovementDescription(''); setMovementCategory('');
  };
  const createTransfer = () => {
    if (!transferFrom || !transferTo || transferFrom === transferTo || parseMoney(transferAmount) <= 0) return;
    submit('financial_transfer', { p_barbershop_id: shopId, p_from_account_id: transferFrom, p_to_account_id: transferTo,
      p_amount: parseMoney(transferAmount), p_occurred_at: new Date().toISOString(), p_idempotency_key: crypto.randomUUID() });
    setTransferAmount('');
  };

  const selectAccount = (value: string, onChange: (v: string) => void, prompt = 'Selecione a conta') => (
    <select className={field} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{prompt}</option>{activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
  );
  const selectCategory = (value: string, onChange: (v: string) => void, kind: 'income'|'expense') => (
    <select className={field} value={value} onChange={(e) => onChange(e.target.value)}><option value="">Sem categoria</option>{(categories.data ?? []).filter((c) => c.kind === kind).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
  );
  const titleForm = (kind: 'payable'|'receivable') => (
    <form className="grid gap-3 rounded-xl border border-[#3a3c3d] bg-[#202223] p-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); createTitle(kind); }}>
      <label className="space-y-1 text-xs text-[#aaa69e] md:col-span-2">Descrição<input required minLength={2} className={field} value={titleDescription} onChange={(e) => setTitleDescription(e.target.value)} placeholder={kind === 'payable' ? 'Ex.: aluguel, compra de produtos' : 'Ex.: serviço ou venda pendente'} /></label>
      <label className="space-y-1 text-xs text-[#aaa69e]">Valor<input required className={field} inputMode="decimal" value={titleAmount} onChange={(e) => setTitleAmount(e.target.value)} placeholder="0,00" /></label>
      <label className="space-y-1 text-xs text-[#aaa69e]">Vencimento<input required type="date" className={field} value={titleDue} onChange={(e) => setTitleDue(e.target.value)} /></label>
      <label className="space-y-1 text-xs text-[#aaa69e]">Competência<input required type="date" className={field} value={titleCompetence} onChange={(e) => setTitleCompetence(e.target.value)} /></label>
      <label className="space-y-1 text-xs text-[#aaa69e]">Categoria{selectCategory(titleCategory,setTitleCategory,kind === 'payable' ? 'expense' : 'income')}</label>
      {kind === 'payable' ? <label className="space-y-1 text-xs text-[#aaa69e] md:col-span-2">Fornecedor<select className={field} value={titleSupplier} onChange={(e) => setTitleSupplier(e.target.value)}><option value="">Não vincular fornecedor</option>{(suppliers.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label> :
        <label className="space-y-1 text-xs text-[#aaa69e] md:col-span-2">Nome do cliente (opcional)<input className={field} value={titleCustomer} onChange={(e) => setTitleCustomer(e.target.value)} /></label>}
      <Button type="submit" loading={run.isPending} disabled={!titleDescription.trim() || parseMoney(titleAmount) <= 0} className="md:col-span-2">Cadastrar {kind === 'payable' ? 'conta a pagar' : 'valor a receber'}</Button>
    </form>
  );

  return (
    <section className="space-y-4" aria-labelledby="finance-operations-title">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#d6a77e]">Operação financeira</p><h2 id="finance-operations-title" className="mt-1 text-xl font-bold text-[#f2f0eb]">Contas e lançamentos</h2><p className="text-sm text-[#918d85]">Cadastros, compromissos e movimentações do caixa.</p></div>
        <span className="text-xs text-[#918d85]">Acesso restrito ao proprietário</span>
      </div>
      {errorMessage ? <Alert>{errorMessage}</Alert> : null}
      {([accounts,categories,suppliers,payables,receivables,movements].some((q) => q.isError)) ? <Alert tone="info">Algumas listas não puderam ser carregadas. Confirme se as migrations do financeiro avançado já estão instaladas neste ambiente.</Alert> : null}
      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Áreas financeiras">
        {tabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab===item.id} onClick={() => setTab(item.id)} className={`shrink-0 rounded-xl border px-3 py-2 text-sm font-semibold transition ${tab===item.id ? 'border-[#c58a5a]/60 bg-[#a96f43]/15 text-[#f0d8c1]' : 'border-[#3a3c3d] bg-[#1c1d1e] text-[#aaa69e] hover:bg-[#252728]'}`}>{item.label}</button>)}
      </div>

      {tab === 'accounts' ? <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
        <form className="space-y-3 rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5" onSubmit={(e) => {e.preventDefault();createAccount();}}>
          <h3 className="font-semibold text-[#f2f0eb]">Nova conta financeira</h3>
          <label className="block space-y-1 text-xs text-[#aaa69e]">Nome<input required minLength={2} className={field} value={accountName} onChange={(e)=>setAccountName(e.target.value)} placeholder="Ex.: Banco principal" /></label>
          <label className="block space-y-1 text-xs text-[#aaa69e]">Tipo<select className={field} value={accountType} onChange={(e)=>setAccountType(e.target.value)}><option value="cash">Dinheiro / caixa</option><option value="bank">Conta bancária</option><option value="digital">Carteira digital</option></select></label>
          <label className="block space-y-1 text-xs text-[#aaa69e]">Saldo inicial<input className={field} inputMode="decimal" value={openingBalance} onChange={(e)=>setOpeningBalance(e.target.value)} /></label>
          <Button type="submit" loading={run.isPending} disabled={accountName.trim().length<2}>Criar conta</Button>
        </form>
        <div className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5"><h3 className="mb-3 font-semibold text-[#f2f0eb]">Contas cadastradas</h3>
          {(accounts.data ?? []).map((a)=><div key={a.id} className="flex items-center justify-between gap-3 border-t border-[#343637] py-3 first:border-0"><div><p className="text-sm font-medium text-[#f2f0eb]">{a.name}</p><p className="text-xs text-[#918d85]">{a.account_type==='cash'?'Dinheiro':a.account_type==='bank'?'Conta bancária':'Carteira digital'} · Saldo inicial {brl(a.opening_balance)}</p></div><span className={`text-xs ${a.active?'text-emerald-300':'text-[#918d85]'}`}>{a.active?'Ativa':'Inativa'}</span></div>)}
          {accounts.isLoading?<p className="text-sm text-[#918d85]">Carregando…</p>:null}
        </div>
      </div> : null}

      {tab === 'payables' || tab === 'receivables' ? <div className="space-y-4">
        {titleForm(tab==='payables'?'payable':'receivable')}
        <div className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5">
          <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold text-[#f2f0eb]">{tab==='payables'?'Contas a pagar':'Valores a receber'}</h3><span className="text-xs text-[#918d85]">{tab==='payables'?openPayables.length:openReceivables.length} em aberto</span></div>
          {(tab==='payables'?payables.data??[]:receivables.data??[]).map((item) => {
            const isPayable = tab==='payables';
            const total = item.amount;
            const settled = isPayable ? (item as z.infer<typeof payableSchema>[number]).paid_amount : (item as z.infer<typeof receivableSchema>[number]).received_amount;
            const remaining = total-settled;
            const status = item.status;
            return <div key={item.id} className="flex flex-col gap-3 border-t border-[#343637] py-3 first:border-0 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0"><p className="truncate text-sm font-semibold text-[#f2f0eb]">{item.description}</p><p className="mt-1 text-xs text-[#918d85]">Vencimento {dateLabel(item.due_date)} · {labelStatus(status)} · {brl(settled)} de {brl(total)}</p></div>
              <div className="flex items-center gap-2"><strong className="text-sm tabular-nums text-[#f2f0eb]">{brl(remaining)}</strong>{['open','partial'].includes(status)?<Button variant="secondary" onClick={()=>{setPaymentTarget({id:item.id,kind:isPayable?'payable':'receivable',remaining});setPaymentAmount(inputValue(remaining));}}> {isPayable?'Pagar':'Receber'} </Button>:null}</div>
              {paymentTarget?.id===item.id?<form className="grid w-full gap-2 rounded-xl bg-[#252728] p-3 sm:grid-cols-3" onSubmit={(e)=>{e.preventDefault();settle();}}>
                {selectAccount(paymentAccount,setPaymentAccount,'Conta de caixa/banco')}
                <input aria-label="Valor da baixa" className={field} inputMode="decimal" value={paymentAmount} onChange={(e)=>setPaymentAmount(e.target.value)} />
                <Button type="submit" loading={run.isPending} disabled={!paymentAccount||parseMoney(paymentAmount)<=0||parseMoney(paymentAmount)>remaining}>Confirmar {isPayable?'pagamento':'recebimento'}</Button>
              </form>:null}
            </div>;
          })}
          {(tab==='payables'?payables.data:receivables.data)?.length===0?<p className="py-5 text-center text-sm text-[#918d85]">Nenhum registro encontrado.</p>:null}
        </div>
      </div> : null}

      {tab === 'suppliers' ? <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
        <form className="space-y-3 rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5" onSubmit={(e)=>{e.preventDefault();createSupplier();}}>
          <h3 className="font-semibold text-[#f2f0eb]">Novo fornecedor</h3>
          <label className="block space-y-1 text-xs text-[#aaa69e]">Nome<input required minLength={2} className={field} value={supplierName} onChange={(e)=>setSupplierName(e.target.value)} /></label>
          <label className="block space-y-1 text-xs text-[#aaa69e]">Telefone<input className={field} value={supplierPhone} onChange={(e)=>setSupplierPhone(e.target.value)} /></label>
          <label className="block space-y-1 text-xs text-[#aaa69e]">E-mail<input type="email" className={field} value={supplierEmail} onChange={(e)=>setSupplierEmail(e.target.value)} /></label>
          <Button type="submit" loading={run.isPending} disabled={supplierName.trim().length<2}>Cadastrar fornecedor</Button>
        </form>
        <div className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5"><h3 className="mb-3 font-semibold text-[#f2f0eb]">Fornecedores</h3>
          {(suppliers.data??[]).map((s)=><div key={s.id} className="border-t border-[#343637] py-3 first:border-0"><p className="text-sm font-semibold text-[#f2f0eb]">{s.name}</p><p className="text-xs text-[#918d85]">{s.phone||'Sem telefone'}{s.email?' · '+s.email:''}</p></div>)}
          {suppliers.data?.length===0?<p className="text-sm text-[#918d85]">Nenhum fornecedor cadastrado.</p>:null}
        </div>
      </div> : null}

      {tab === 'categories' ? <div className="grid gap-4 xl:grid-cols-[0.8fr_1.2fr]">
        <form className="space-y-3 rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5" onSubmit={(e)=>{e.preventDefault();createCategory();}}>
          <h3 className="font-semibold text-[#f2f0eb]">Nova categoria</h3>
          <label className="block space-y-1 text-xs text-[#aaa69e]">Tipo<select className={field} value={categoryKind} onChange={(e)=>setCategoryKind(e.target.value as 'income'|'expense')}><option value="expense">Despesa</option><option value="income">Receita</option></select></label>
          <label className="block space-y-1 text-xs text-[#aaa69e]">Nome<input required minLength={2} className={field} value={categoryName} onChange={(e)=>setCategoryName(e.target.value)} placeholder="Ex.: Aluguel, produtos, serviços" /></label>
          <Button type="submit" loading={run.isPending} disabled={categoryName.trim().length<2}>Criar categoria</Button>
        </form>
        <div className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5"><h3 className="mb-3 font-semibold text-[#f2f0eb]">Categorias ativas</h3>
          {(categories.data??[]).map((c)=><div key={c.id} className="flex justify-between border-t border-[#343637] py-3 first:border-0"><span className="text-sm text-[#f2f0eb]">{c.name}</span><span className="text-xs text-[#918d85]">{c.kind==='income'?'Receita':'Despesa'}</span></div>)}
          {categories.data?.length===0?<p className="text-sm text-[#918d85]">Nenhuma categoria cadastrada.</p>:null}
        </div>
      </div> : null}

      {tab === 'movements' ? <div className="grid gap-4 xl:grid-cols-2">
        <form className="space-y-3 rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5" onSubmit={(e)=>{e.preventDefault();createMovement();}}>
          <h3 className="font-semibold text-[#f2f0eb]">Lançamento manual</h3>
          <label className="block space-y-1 text-xs text-[#aaa69e]">Tipo<select className={field} value={movementDirection} onChange={(e)=>{setMovementDirection(e.target.value as 'in'|'out');setMovementCategory('');}}><option value="in">Entrada / receita</option><option value="out">Saída / despesa</option></select></label>
          {selectAccount(movementAccount,setMovementAccount)}
          {selectCategory(movementCategory,setMovementCategory,movementDirection==='in'?'income':'expense')}
          <label className="block space-y-1 text-xs text-[#aaa69e]">Descrição<input required className={field} value={movementDescription} onChange={(e)=>setMovementDescription(e.target.value)} /></label>
          <div className="grid grid-cols-2 gap-2"><label className="space-y-1 text-xs text-[#aaa69e]">Valor<input required className={field} inputMode="decimal" value={movementAmount} onChange={(e)=>setMovementAmount(e.target.value)} /></label><label className="space-y-1 text-xs text-[#aaa69e]">Data<input type="date" className={field} value={movementDate} onChange={(e)=>setMovementDate(e.target.value)} /></label></div>
          <Button type="submit" loading={run.isPending} disabled={!movementAccount||!movementDescription.trim()||parseMoney(movementAmount)<=0}>Registrar lançamento</Button>
          <p className="text-xs leading-5 text-[#918d85]">Use para receitas ou despesas que ainda não estejam ligadas a uma conta a pagar/receber ou a um agendamento.</p>
        </form>
        <div className="space-y-4">
          <form className="space-y-3 rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5" onSubmit={(e)=>{e.preventDefault();createTransfer();}}>
            <h3 className="font-semibold text-[#f2f0eb]">Transferir entre contas</h3>
            {selectAccount(transferFrom,setTransferFrom,'Conta de origem')}
            {selectAccount(transferTo,setTransferTo,'Conta de destino')}
            <label className="block space-y-1 text-xs text-[#aaa69e]">Valor<input className={field} inputMode="decimal" value={transferAmount} onChange={(e)=>setTransferAmount(e.target.value)} /></label>
            <Button type="submit" variant="secondary" loading={run.isPending} disabled={!transferFrom||!transferTo||transferFrom===transferTo||parseMoney(transferAmount)<=0}>Confirmar transferência</Button>
            <p className="text-xs text-[#918d85]">Transferências não são contabilizadas como receita ou despesa.</p>
          </form>
          <div className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5"><h3 className="mb-3 font-semibold text-[#f2f0eb]">Movimentações recentes</h3>
            {(movements.data??[]).slice(0,12).map((m)=><div key={m.id} className="flex items-center justify-between gap-2 border-t border-[#343637] py-3 first:border-0"><div className="min-w-0"><p className="truncate text-sm text-[#f2f0eb]">{m.description||m.movement_kind}</p><p className="text-xs text-[#918d85]">{m.account?.name??'Conta'} · {dateLabel(m.occurred_at.slice(0,10))}</p></div><strong className={`shrink-0 text-sm ${m.direction==='in'?'text-emerald-300':'text-rose-300'}`}>{m.direction==='in'?'+':'−'}{brl(m.amount)}</strong></div>)}
            {movements.data?.length===0?<p className="text-sm text-[#918d85]">Nenhum lançamento ainda.</p>:null}
          </div>
        </div>
      </div> : null}
      <p className="text-xs leading-5 text-[#77736d]">Cada operação passa por validações no banco e recebe uma chave de idempotência. Pagamentos e recebimentos parciais atualizam o título e o livro-caixa na mesma transação.</p>
    </section>
  );
}
