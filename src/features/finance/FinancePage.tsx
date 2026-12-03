import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { describeError, parseMoney } from '@/shared/lib/errors';
import { brl, formatDateTime } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { FullPageMessage } from '@/shared/ui/Screen';

const input = 'block min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-base';
const reportSchema = z.array(z.object({ income_total: z.number(), refunds_total: z.number(), expenses_total: z.number(), result: z.number() }));
const unsettledSchema = z.array(z.object({
  appointment_id: z.string().uuid(), starts_at: z.string(), customer_name: z.string(), price: z.number(), paid: z.number(), balance: z.number(), same_day_passed: z.boolean(),
}));
const methodSchema = z.array(z.object({ id: z.string().uuid(), name: z.string(), active: z.boolean() }));
const expenseSchema = z.array(z.object({ id: z.string().uuid(), category: z.string(), amount: z.number(), expense_date: z.string(), status: z.string(), description: z.string().nullable() }));

export function FinancePage() {
  const { active } = useBarbershops();
  const qc = useQueryClient();
  const shopId = active?.barbershop.id ?? '';
  const tz = active?.barbershop.timezone ?? 'America/Sao_Paulo';
  const range = useMemo(() => {
    const n = new Date();
    return { from: new Date(n.getFullYear(), n.getMonth(), 1).toISOString(), to: new Date(n.getFullYear(), n.getMonth() + 1, 1).toISOString() };
  }, []);
  const enabled = Boolean(active) && active?.membership.role === 'owner';

  const report = useQuery({ queryKey: ['report', shopId], enabled, queryFn: async () => {
    const { data, error } = await supabase.rpc('financial_report', { p_barbershop_id: shopId, p_from: range.from, p_to: range.to });
    if (error) throw error; return reportSchema.parse(data)[0] ?? null; } });
  const unsettled = useQuery({ queryKey: ['unsettled', shopId], enabled, queryFn: async () => {
    const { data, error } = await supabase.rpc('unsettled_appointments', { p_barbershop_id: shopId });
    if (error) throw error; return unsettledSchema.parse(data); } });
  const methods = useQuery({ queryKey: ['methods', shopId], enabled, queryFn: async () => {
    const { data, error } = await supabase.from('payment_methods').select('id,name,active').eq('barbershop_id', shopId).eq('active', true).order('name');
    if (error) throw error; return methodSchema.parse(data); } });
  const expenses = useQuery({ queryKey: ['expenses', shopId], enabled, queryFn: async () => {
    const { data, error } = await supabase.from('expenses').select('id,category,amount,expense_date,status,description').eq('barbershop_id', shopId).order('expense_date', { ascending: false }).limit(30);
    if (error) throw error; return expenseSchema.parse(data); } });

  const [payFor, setPayFor] = useState<{ id: string; key: string } | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('');
  const [category, setCategory] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const refreshAll = async () => { await Promise.all(['report', 'unsettled', 'expenses'].map((k) => qc.invalidateQueries({ queryKey: [k, shopId] }))); };

  const pay = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('register_appointment_payment', {
        p_appointment_id: payFor!.id, p_amount: parseMoney(amount), p_method_id: method, p_idempotency_key: payFor!.key });
      if (error) throw error;
    },
    onSuccess: async () => { setPayFor(null); setAmount(''); await refreshAll(); },
  });
  const addExpense = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('register_expense', { p_barbershop_id: shopId, p_category: category, p_amount: parseMoney(expAmount), p_expense_date: expDate });
      if (error) throw error;
    },
    onSuccess: async () => { setCategory(''); setExpAmount(''); await refreshAll(); },
  });

  if (!active) return <FullPageMessage>Carregando…</FullPageMessage>;
  if (active.membership.role !== 'owner') return <FullPageMessage>Apenas o proprietário acessa o financeiro geral.</FullPageMessage>;
  const r = report.data;

  return (
    <div className="mx-auto min-h-screen max-w-3xl px-4 py-6">
      <header className="flex items-center justify-between border-b border-slate-200 pb-4">
        <h1 className="text-xl font-semibold">Financeiro (mês atual)</h1>
        <Link to="/" className="text-sm font-medium text-brand-700 underline">Voltar</Link>
      </header>
      {pay.isError || addExpense.isError ? <div className="mt-4"><Alert>{describeError(pay.error ?? addExpense.error)}</Alert></div> : null}

      <section className="mt-6" aria-labelledby="resumo">
        <h2 id="resumo" className="text-lg font-semibold">Resumo</h2>
        {r ? (
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-1 text-sm">
            <dt>Recebido</dt><dd>{brl(r.income_total)}</dd>
            <dt>Estornos</dt><dd>{brl(r.refunds_total)}</dd>
            <dt>Despesas</dt><dd>{brl(r.expenses_total)}</dd>
            <dt className="font-semibold">Resultado</dt><dd className="font-semibold">{brl(r.result)}</dd>
          </dl>
        ) : <p className="text-sm text-slate-600">Sem dados no período.</p>}
      </section>

      <section className="mt-8 space-y-2" aria-labelledby="abertos">
        <h2 id="abertos" className="text-lg font-semibold">Atendimentos com saldo a receber</h2>
        {unsettled.data?.length === 0 ? <p className="text-sm text-slate-600">Nenhum saldo em aberto.</p> : null}
        <ul className="space-y-2">
          {unsettled.data?.map((u) => (
            <li key={u.appointment_id} className="rounded-md border border-slate-300 p-3 text-sm">
              <p>{formatDateTime(u.starts_at, tz)} · {u.customer_name}</p>
              <p className="text-slate-700">Valor {brl(u.price)} · recebido {brl(u.paid)} · <strong>falta {brl(u.balance)}</strong>{u.same_day_passed ? ' · prazo do dia encerrado' : ''}</p>
              <Button className="mt-2" variant="secondary" onClick={() => { setPayFor({ id: u.appointment_id, key: crypto.randomUUID() }); setAmount(String(u.balance).replace('.', ',')); }}>Registrar pagamento</Button>
              {payFor?.id === u.appointment_id ? (
                <form className="mt-3 grid grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); pay.mutate(); }}>
                  <input aria-label="Valor" inputMode="decimal" className={input} value={amount} onChange={(e) => setAmount(e.target.value)} />
                  <select aria-label="Forma de pagamento" className={input} value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="">Forma de pagamento</option>
                    {methods.data?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  <Button type="submit" className="col-span-2" loading={pay.isPending} disabled={!method || !amount}>Confirmar pagamento</Button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-600">Só atendimentos marcados como concluídos aparecem aqui.</p>
      </section>

      <section className="mt-8 space-y-2" aria-labelledby="desp">
        <h2 id="desp" className="text-lg font-semibold">Despesas</h2>
        <form className="grid grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); addExpense.mutate(); }}>
          <input aria-label="Categoria" placeholder="Categoria" className={`${input} col-span-2`} value={category} onChange={(e) => setCategory(e.target.value)} />
          <input aria-label="Valor" placeholder="Valor (R$)" inputMode="decimal" className={input} value={expAmount} onChange={(e) => setExpAmount(e.target.value)} />
          <input aria-label="Data" type="date" className={input} value={expDate} onChange={(e) => setExpDate(e.target.value)} />
          <Button type="submit" className="col-span-2" loading={addExpense.isPending} disabled={category.trim().length < 2 || !expAmount}>Registrar despesa</Button>
        </form>
        <ul className="space-y-1 text-sm">
          {expenses.data?.map((x) => <li key={x.id}>{x.expense_date} · {x.category} · {brl(x.amount)}{x.status === 'voided' ? ' (anulada)' : ''}</li>)}
        </ul>
      </section>
    </div>
  );
}
