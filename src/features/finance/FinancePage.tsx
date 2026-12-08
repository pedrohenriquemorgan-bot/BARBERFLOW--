import { useEffect, useMemo, useState } from 'react';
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
import { AdvancedFinanceOverview } from '@/features/finance/AdvancedFinanceOverview';
import { AdvancedFinanceOperations } from '@/features/finance/AdvancedFinanceOperations';
import { FinancialDreReport } from '@/features/finance/FinancialDreReport';
import { FinancialCashflowReport } from '@/features/finance/FinancialCashflowReport';
import { FinancialGoals } from '@/features/finance/FinancialGoals';
import { FinancialProfitabilityReport } from '@/features/finance/FinancialProfitabilityReport';

const dateKey = (date: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

const zonedMidnightToIso = (key: string, timeZone: string) => {
  const [year, month, day] = key.split('-').map(Number);
  const target = Date.UTC(year!, month! - 1, day!);
  let timestamp = target;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(timestamp));
    const value = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
    const represented = Date.UTC(value('year'), value('month') - 1, value('day'), value('hour'), value('minute'), value('second'));
    timestamp += target - represented;
  }
  return new Date(timestamp).toISOString();
};

const input = 'block min-h-12 w-full rounded-xl border border-[#484a4b] bg-[#252728] px-4 text-base text-[#f2f0eb] outline-none transition focus:border-[#c58a5a] focus:ring-2 focus:ring-[#c58a5a]/20';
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
    const today = dateKey(new Date(), tz);
    const firstDay = `${today.slice(0, 7)}-01`;
    const nextMonth = new Date(`${firstDay}T12:00:00Z`);
    nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
    const nextMonthKey = `${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, '0')}-01`;
    return {
      from: zonedMidnightToIso(firstDay, tz),
      to: zonedMidnightToIso(nextMonthKey, tz),
    };
  }, [tz]);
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
  const [expDate, setExpDate] = useState(dateKey(new Date(), tz));
  useEffect(() => {
    setExpDate(dateKey(new Date(), tz));
  }, [tz]);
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
  const metrics = [
    { label: 'Recebido', value: r ? brl(r.income_total) : '—', detail: 'Entradas no mês', accent: 'text-emerald-300', icon: '↗' },
    { label: 'Estornos', value: r ? brl(r.refunds_total) : '—', detail: 'Valores devolvidos', accent: 'text-rose-300', icon: '↘' },
    { label: 'Despesas', value: r ? brl(r.expenses_total) : '—', detail: 'Custos registrados', accent: 'text-amber-300', icon: '−' },
    { label: 'Resultado', value: r ? brl(r.result) : '—', detail: 'Saldo do período', accent: 'text-[#d6a77e]', icon: '=' },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-7">
      <header className="flex flex-col gap-4 border-b border-[#3a3c3d] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#d6a77e]">Controle financeiro</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#f2f0eb] sm:text-3xl">Financeiro</h1>
          <p className="mt-1 text-sm text-[#aaa69e]">Acompanhe entradas, despesas e valores pendentes.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-xl border border-white/10 bg-[#1c1d1e]/5 px-3 py-2 text-sm text-[#d0ccc4]">Mês atual</span>
          <Link to="/app" className="rounded-xl border border-[#c58a5a]/30 bg-[#a96f43]/10 px-3 py-2 text-sm font-semibold text-[#f0d8c1] transition hover:bg-[#a96f43]/20">Voltar ao painel</Link>
        </div>
      </header>

      <AdvancedFinanceOverview />

      <FinancialDreReport />

      <FinancialCashflowReport />

      <FinancialGoals />

      <FinancialProfitabilityReport />

      <AdvancedFinanceOperations />

      {pay.isError || addExpense.isError ? <Alert>{describeError(pay.error ?? addExpense.error)}</Alert> : null}

      <section aria-labelledby="resumo">
        <div className="mb-4 flex items-center justify-between">
          <div><h2 id="resumo" className="text-lg font-semibold text-[#f2f0eb]">Resumo do período</h2><p className="text-sm text-[#918d85]">Visão consolidada deste mês</p></div>
          {report.isLoading ? <span className="text-xs text-[#918d85]">Atualizando…</span> : null}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {metrics.map((m) => (
            <article key={m.label} className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 shadow-lg shadow-black/10">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-[#aaa69e]">{m.label}</p>
                <span className={`flex h-9 w-9 items-center justify-center rounded-xl bg-[#1c1d1e]/5 text-lg ${m.accent}`}>{m.icon}</span>
              </div>
              <p className="mt-4 text-2xl font-bold tracking-tight text-[#f2f0eb]">{m.value}</p>
              <p className="mt-1 text-xs text-[#918d85]">{m.detail}</p>
            </article>
          ))}
        </div>
        {report.isError ? <div className="mt-3"><Alert>Não foi possível carregar o resumo financeiro.</Alert></div> : null}
      </section>

      <section className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 shadow-lg shadow-black/10 sm:p-6" aria-labelledby="abertos">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div><h2 id="abertos" className="text-lg font-semibold text-[#f2f0eb]">Valores a receber</h2><p className="text-sm text-[#918d85]">Atendimentos concluídos com saldo pendente</p></div>
          <span className="rounded-full bg-[#a96f43]/15 px-3 py-1 text-xs font-semibold text-[#f0d8c1]">{unsettled.data?.length ?? 0} pendentes</span>
        </div>
        {unsettled.isLoading ? <p className="text-sm text-[#918d85]">Carregando atendimentos…</p> : null}
        {unsettled.isError ? <div className="mb-3"><Alert>Não foi possível carregar os valores pendentes.</Alert></div> : null}
        {unsettled.data?.length === 0 ? <p className="rounded-xl border border-dashed border-[#3a3c3d] p-5 text-center text-sm text-[#918d85]">Nenhum saldo em aberto.</p> : null}
        <ul className="space-y-3">
          {unsettled.data?.map((u) => (
            <li key={u.appointment_id} className="rounded-xl border border-[#3a3c3d] bg-[#252728] p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold text-[#f2f0eb]">{u.customer_name}</p>
                  <p className="mt-1 text-xs text-[#918d85]">{formatDateTime(u.starts_at, tz)}</p>
                  <p className="mt-2 text-sm text-[#aaa69e]">Total {brl(u.price)} · recebido {brl(u.paid)} · <strong className="text-amber-200">falta {brl(u.balance)}</strong>{u.same_day_passed ? ' · prazo do dia encerrado' : ''}</p>
                </div>
                <Button variant="secondary" onClick={() => { setPayFor({ id: u.appointment_id, key: crypto.randomUUID() }); setAmount(String(u.balance).replace('.', ',')); }}>Registrar pagamento</Button>
              </div>
              {payFor?.id === u.appointment_id ? (
                <form className="mt-4 grid gap-2 border-t border-[#3a3c3d] pt-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); pay.mutate(); }}>
                  <input aria-label="Valor" inputMode="decimal" className={input} value={amount} onChange={(e) => setAmount(e.target.value)} />
                  <select aria-label="Forma de pagamento" className={input} value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="">Forma de pagamento</option>
                    {methods.data?.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  <Button type="submit" className="sm:col-span-2" loading={pay.isPending} disabled={!method || !amount}>Confirmar pagamento</Button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-[#918d85]">Somente atendimentos marcados como concluídos aparecem nesta lista.</p>
      </section>

      <section className="grid gap-5 xl:grid-cols-[0.85fr_1.15fr]">
        <div className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 shadow-lg shadow-black/10 sm:p-6">
          <div className="mb-5"><h2 className="text-lg font-semibold text-[#f2f0eb]">Registrar despesa</h2><p className="text-sm text-[#918d85]">Adicione um custo da barbearia.</p></div>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); addExpense.mutate(); }}>
            <label className="block space-y-1.5"><span className="text-sm font-medium text-[#d0ccc4]">Categoria</span><input aria-label="Categoria" placeholder="Ex.: produtos, aluguel" className={input} value={category} onChange={(e) => setCategory(e.target.value)} /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5"><span className="text-sm font-medium text-[#d0ccc4]">Valor</span><input aria-label="Valor" placeholder="R$ 0,00" inputMode="decimal" className={input} value={expAmount} onChange={(e) => setExpAmount(e.target.value)} /></label>
              <label className="block space-y-1.5"><span className="text-sm font-medium text-[#d0ccc4]">Data</span><input aria-label="Data" type="date" className={input} value={expDate} onChange={(e) => setExpDate(e.target.value)} /></label>
            </div>
            <Button type="submit" className="w-full" loading={addExpense.isPending} disabled={category.trim().length < 2 || !expAmount}>Registrar despesa</Button>
          </form>
        </div>

        <div className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 shadow-lg shadow-black/10 sm:p-6">
          <div className="mb-5"><h2 className="text-lg font-semibold text-[#f2f0eb]">Últimas despesas</h2><p className="text-sm text-[#918d85]">Histórico dos lançamentos recentes</p></div>
          {expenses.isLoading ? <p className="text-sm text-[#918d85]">Carregando despesas…</p> : null}
          {expenses.data?.length === 0 ? <p className="rounded-xl border border-dashed border-[#3a3c3d] p-5 text-center text-sm text-[#918d85]">Nenhuma despesa registrada.</p> : null}
          <ul className="divide-y divide-slate-200">
            {expenses.data?.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0"><p className="truncate text-sm font-medium text-[#e3e0d9]">{x.category}</p><p className="mt-1 text-xs text-[#918d85]">{new Date(`${x.expense_date}T12:00:00`).toLocaleDateString('pt-BR')}{x.status === 'voided' ? ' · Anulada' : ''}</p></div>
                <p className="shrink-0 text-sm font-semibold text-[#f2f0eb]">{brl(x.amount)}</p>
              </li>
            ))}
          </ul>
          {expenses.isError ? <div className="mt-3"><Alert>Não foi possível carregar as despesas.</Alert></div> : null}
          {methods.isError ? <div className="mt-3"><Alert>Não foi possível carregar as formas de pagamento.</Alert></div> : null}
        </div>
      </section>
    </div>
  );
}
