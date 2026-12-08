import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { brl } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';

const accountSchema = z.array(z.object({
  id: z.string().uuid(), name: z.string(), account_type: z.enum(['cash', 'bank', 'digital']),
  opening_balance: z.number(), opening_balance_date: z.string(), active: z.boolean(),
}));
const movementSchema = z.array(z.object({
  id: z.string().uuid(), account_id: z.string().uuid(), direction: z.enum(['in', 'out']),
  movement_kind: z.string(), amount: z.number(), occurred_at: z.string(),
  description: z.string().nullable(), account: z.object({ name: z.string() }).nullable().optional(),
}));
const titleSchema = z.array(z.object({
  id: z.string().uuid(), description: z.string(), amount: z.number(),
  paid_amount: z.number().optional(), received_amount: z.number().optional(),
  due_date: z.string(), status: z.string(),
}));

const money = (value: number) => brl(value);
const dateLabel = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR');
const accountTypeLabel = (value: string) => value === 'cash' ? 'Dinheiro' : value === 'bank' ? 'Conta bancária' : 'Digital';
const movementLabel: Record<string, string> = {
  income: 'Receita', expense: 'Despesa', refund: 'Estorno', payable_payment: 'Pagamento de conta',
  receivable_payment: 'Recebimento', transfer: 'Transferência', adjustment: 'Ajuste',
};

export function AdvancedFinanceOverview() {
  const { active } = useBarbershops();
  const shopId = active?.barbershop.id ?? '';
  const enabled = Boolean(active && active.membership.role === 'owner');

  const accounts = useQuery({
    queryKey: ['advanced-finance-accounts', shopId], enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('financial_accounts')
        .select('id,name,account_type,opening_balance,opening_balance_date,active')
        .eq('barbershop_id', shopId).order('created_at');
      if (error) throw error;
      return accountSchema.parse(data);
    },
  });
  const movements = useQuery({
    queryKey: ['advanced-finance-movements', shopId], enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('financial_cash_movements')
        .select('id,account_id,direction,movement_kind,amount,occurred_at,description,account:financial_accounts(name)')
        .eq('barbershop_id', shopId).order('occurred_at', { ascending: false }).limit(100);
      if (error) throw error;
      return movementSchema.parse(data);
    },
  });
  const payables = useQuery({
    queryKey: ['advanced-finance-payables', shopId], enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('financial_payables')
        .select('id,description,amount,paid_amount,due_date,status')
        .eq('barbershop_id', shopId).in('status', ['open', 'partial'])
        .order('due_date').limit(100);
      if (error) throw error;
      return titleSchema.parse(data);
    },
  });
  const receivables = useQuery({
    queryKey: ['advanced-finance-receivables', shopId], enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('financial_receivables')
        .select('id,description,amount,received_amount,due_date,status')
        .eq('barbershop_id', shopId).in('status', ['open', 'partial'])
        .order('due_date').limit(100);
      if (error) throw error;
      return titleSchema.parse(data);
    },
  });

  const summary = useMemo(() => {
    const movementRows = movements.data ?? [];
    const accountRows = accounts.data ?? [];
    const cashIn = movementRows.filter((m) => m.direction === 'in' && m.movement_kind !== 'transfer')
      .reduce((sum, m) => sum + m.amount, 0);
    const cashOut = movementRows.filter((m) => m.direction === 'out' && m.movement_kind !== 'transfer')
      .reduce((sum, m) => sum + m.amount, 0);
    const balances = accountRows.map((account) => {
      const accountMovements = movementRows.filter((m) => m.account_id === account.id);
      const sinceOpening = accountMovements.filter((m) => m.occurred_at.slice(0, 10) >= account.opening_balance_date);
      const incoming = sinceOpening.filter((m) => m.direction === 'in').reduce((sum, m) => sum + m.amount, 0);
      const outgoing = sinceOpening.filter((m) => m.direction === 'out').reduce((sum, m) => sum + m.amount, 0);
      return { ...account, balance: account.opening_balance + incoming - outgoing };
    });
    const payableOpen = (payables.data ?? []).reduce((sum, item) => sum + item.amount - (item.paid_amount ?? 0), 0);
    const receivableOpen = (receivables.data ?? []).reduce((sum, item) => sum + item.amount - (item.received_amount ?? 0), 0);
    return { cashIn, cashOut, balances, totalBalance: balances.reduce((sum, item) => sum + item.balance, 0), payableOpen, receivableOpen };
  }, [accounts.data, movements.data, payables.data, receivables.data]);

  const failed = [accounts, movements, payables, receivables].some((query) => query.isError);
  const loading = [accounts, movements, payables, receivables].some((query) => query.isLoading);
  const currency = (value: number) => money(value);
  const metrics = [
    { label: 'Entradas recebidas', value: currency(summary.cashIn), hint: 'Movimentos registrados no livro-caixa', tone: 'text-emerald-300', symbol: '↙' },
    { label: 'Saídas realizadas', value: currency(summary.cashOut), hint: 'Pagamentos, despesas e estornos', tone: 'text-rose-300', symbol: '↗' },
    { label: 'Saldo nas contas', value: currency(summary.totalBalance), hint: 'Saldo inicial + entradas − saídas', tone: 'text-[#d6a77e]', symbol: '◈' },
    { label: 'Contas a pagar', value: currency(summary.payableOpen), hint: 'Saldo ainda não quitado', tone: 'text-amber-200', symbol: '−' },
  ];

  return (
    <section className="space-y-5" aria-labelledby="advanced-finance-title">
      <div className="flex flex-col gap-3 border-b border-[#3a3c3d] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#d6a77e]">Gestão financeira · ERP</p>
          <h2 id="advanced-finance-title" className="mt-2 text-2xl font-bold tracking-tight text-[#f2f0eb]">Visão executiva</h2>
          <p className="mt-1 text-sm text-[#aaa69e]">Acompanhe o dinheiro movimentado e os compromissos financeiros da barbearia.</p>
        </div>
        <span className="w-fit rounded-full border border-[#3a3c3d] bg-[#1c1d1e] px-3 py-1.5 text-xs text-[#aaa69e]">Livro-caixa avançado</span>
      </div>

      {failed ? (
        <Alert tone="info">O financeiro avançado ainda depende da aplicação das novas migrations no ambiente conectado. Os dados do financeiro atual continuam disponíveis abaixo.</Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => (
          <article key={metric.label} className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 shadow-lg shadow-black/10">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-medium text-[#aaa69e]">{metric.label}</p>
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl bg-[#292b2c] text-lg ${metric.tone}`}>{metric.symbol}</span>
            </div>
            <p className="mt-4 text-2xl font-bold tracking-tight text-[#f2f0eb]">{loading ? '—' : metric.value}</p>
            <p className="mt-1 text-xs text-[#918d85]">{metric.hint}</p>
          </article>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
        <section className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 sm:p-6" aria-labelledby="accounts-title">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div><h3 id="accounts-title" className="font-semibold text-[#f2f0eb]">Contas e caixas</h3><p className="mt-1 text-xs text-[#918d85]">Saldo calculado por conta</p></div>
            <span className="rounded-lg bg-[#292b2c] px-2.5 py-1 text-xs text-[#aaa69e]">{accounts.data?.length ?? 0} contas</span>
          </div>
          {accounts.isLoading ? <p className="text-sm text-[#918d85]">Carregando contas…</p> : null}
          {accounts.data?.length === 0 ? <p className="rounded-xl border border-dashed border-[#3a3c3d] p-4 text-sm text-[#918d85]">Nenhuma conta cadastrada.</p> : null}
          <ul className="divide-y divide-[#343637]">
            {summary.balances.map((account) => (
              <li key={account.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#292b2c] text-[#d6a77e]">◈</span>
                  <div className="min-w-0"><p className="truncate text-sm font-semibold text-[#e9e6df]">{account.name}</p><p className="mt-0.5 text-xs text-[#918d85]">{accountTypeLabel(account.account_type)}</p></div>
                </div>
                <p className="shrink-0 text-sm font-semibold tabular-nums text-[#f2f0eb]">{currency(account.balance)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 sm:p-6" aria-labelledby="movements-title">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div><h3 id="movements-title" className="font-semibold text-[#f2f0eb]">Movimentações recentes</h3><p className="mt-1 text-xs text-[#918d85]">Últimos lançamentos no livro-caixa</p></div>
            <span className="rounded-lg bg-[#292b2c] px-2.5 py-1 text-xs text-[#aaa69e]">{movements.data?.length ?? 0} registros</span>
          </div>
          {movements.isLoading ? <p className="text-sm text-[#918d85]">Carregando movimentações…</p> : null}
          {movements.data?.length === 0 ? <p className="rounded-xl border border-dashed border-[#3a3c3d] p-4 text-sm text-[#918d85]">Nenhuma movimentação registrada.</p> : null}
          <ul className="divide-y divide-[#343637]">
            {(movements.data ?? []).slice(0, 6).map((movement) => (
              <li key={movement.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0"><p className="truncate text-sm font-medium text-[#e9e6df]">{movement.description || movementLabel[movement.movement_kind] || 'Movimentação'}</p><p className="mt-0.5 text-xs text-[#918d85]">{movementLabel[movement.movement_kind] || movement.movement_kind} · {movement.account?.name || 'Conta'} · {dateLabel(movement.occurred_at.slice(0, 10))}</p></div>
                <p className={`shrink-0 text-sm font-semibold tabular-nums ${movement.direction === 'in' ? 'text-emerald-300' : 'text-rose-300'}`}>{movement.direction === 'in' ? '+' : '−'} {currency(movement.amount)}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <section className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 sm:p-6" aria-labelledby="payables-title">
          <div className="mb-4 flex items-center justify-between"><div><h3 id="payables-title" className="font-semibold text-[#f2f0eb]">Próximas contas a pagar</h3><p className="mt-1 text-xs text-[#918d85]">Compromissos em aberto</p></div><span className="text-sm font-semibold text-amber-200">{currency(summary.payableOpen)}</span></div>
          {(payables.data ?? []).slice(0, 4).map((item) => <div key={item.id} className="flex items-center justify-between gap-3 border-t border-[#343637] py-3 first:border-0"><div className="min-w-0"><p className="truncate text-sm text-[#e9e6df]">{item.description}</p><p className="text-xs text-[#918d85]">Vence em {dateLabel(item.due_date)}</p></div><p className="shrink-0 text-sm font-semibold text-[#f2f0eb]">{currency(item.amount - (item.paid_amount ?? 0))}</p></div>)}
          {payables.data?.length === 0 ? <p className="text-sm text-[#918d85]">Nenhuma conta em aberto.</p> : null}
        </section>
        <section className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 sm:p-6" aria-labelledby="receivables-title">
          <div className="mb-4 flex items-center justify-between"><div><h3 id="receivables-title" className="font-semibold text-[#f2f0eb]">Valores a receber</h3><p className="mt-1 text-xs text-[#918d85]">Créditos pendentes</p></div><span className="text-sm font-semibold text-emerald-200">{currency(summary.receivableOpen)}</span></div>
          {(receivables.data ?? []).slice(0, 4).map((item) => <div key={item.id} className="flex items-center justify-between gap-3 border-t border-[#343637] py-3 first:border-0"><div className="min-w-0"><p className="truncate text-sm text-[#e9e6df]">{item.description}</p><p className="text-xs text-[#918d85]">Vence em {dateLabel(item.due_date)}</p></div><p className="shrink-0 text-sm font-semibold text-[#f2f0eb]">{currency(item.amount - (item.received_amount ?? 0))}</p></div>)}
          {receivables.data?.length === 0 ? <p className="text-sm text-[#918d85]">Nenhum valor em aberto.</p> : null}
        </section>
      </div>
      <p className="text-xs leading-5 text-[#77736d]">Este painel apresenta movimentos já registrados no novo livro-caixa. Receita, dinheiro recebido, saldo disponível e lucro são conceitos diferentes; o lucro contábil será exibido somente após a integração das competências e despesas legadas.</p>
    </section>
  );
}
