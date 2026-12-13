import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { brl } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';

const dreSchema = z.object({
  from: z.string(), to: z.string(),
  income_total: z.coerce.number(), refunds_total: z.coerce.number(),
  expenses_total: z.coerce.number(), commissions_total: z.coerce.number(),
  result: z.coerce.number(),
});
const dateKey = (date: Date) => {
  const y=date.getFullYear(), m=String(date.getMonth()+1).padStart(2,'0');
  return `${y}-${m}-01`;
};
const nextMonth = (key: string) => {
  const [y,m]=key.split('-').map(Number);
  return `${m===12?y!+1:y!}-${String(m===12?1:m!+1).padStart(2,'0')}-01`;
};
const input = 'min-h-10 rounded-xl border border-[#484a4b] bg-[#252728] px-3 text-sm text-[#f2f0eb] outline-none focus:border-[#c58a5a]';

export function FinancialDreReport() {
  const { active } = useBarbershops();
  const shopId=active?.barbershop.id??'';
  const [from,setFrom]=useState(dateKey(new Date()));
  const [to,setTo]=useState(nextMonth(dateKey(new Date())));
  const query=useQuery({
    queryKey:['financial-dre',shopId,from,to],
    enabled:Boolean(shopId&&active?.membership.role==='owner'&&from&&to&&to>from),
    queryFn:async()=>{
      const {data,error}=await supabase.rpc('financial_dre_summary' as never,{
        p_barbershop_id:shopId,p_from:from,p_to:to,
      } as never);
      if(error) throw error;
      return dreSchema.parse(data);
    },
  });
  const r=query.data;
  const cards=[
    {label:'Receitas por competência',value:r?.income_total,detail:'Atendimentos, recebíveis e receitas avulsas',tone:'text-emerald-300'},
    {label:'Estornos',value:r?.refunds_total,detail:'Valores devolvidos ou estornados',tone:'text-rose-300'},
    {label:'Despesas',value:r?.expenses_total,detail:'Despesas e contas a pagar pela competência',tone:'text-amber-200'},
    {label:'Comissões',value:r?.commissions_total,detail:'Comissões geradas para profissionais',tone:'text-[#d6a77e]'},
  ];
  return <section className="space-y-4 rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 sm:p-6" aria-labelledby="dre-heading">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div><p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#d6a77e]">Contabilidade gerencial</p><h2 id="dre-heading" className="mt-1 text-xl font-bold text-[#f2f0eb]">DRE por competência</h2><p className="mt-1 text-sm text-[#918d85]">Resultado econômico do período, mesmo quando títulos ainda não foram liquidados.</p></div>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-xs text-[#aaa69e]">Início<input aria-label="Início do período DRE" type="date" className={input+' block w-full'} value={from} onChange={e=>setFrom(e.target.value)} /></label>
        <label className="space-y-1 text-xs text-[#aaa69e]">Fim (exclusivo)<input aria-label="Fim do período DRE" type="date" className={input+' block w-full'} value={to} onChange={e=>setTo(e.target.value)} /></label>
      </div>
    </div>
    {to<=from?<Alert>O fim do período precisa ser posterior ao início.</Alert>:null}
    {query.isError?<Alert>Não foi possível calcular a DRE. Confirme se a migration de DRE já foi instalada neste ambiente.</Alert>:null}
    {query.isLoading?<p className="text-sm text-[#918d85]">Calculando resultado…</p>:null}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map(c=><article key={c.label} className="rounded-xl border border-[#343637] bg-[#222425] p-4">
        <p className="text-xs font-medium text-[#aaa69e]">{c.label}</p><p className={`mt-3 text-xl font-bold tabular-nums ${c.tone}`}>{c.value===undefined?'—':brl(c.value)}</p><p className="mt-1 text-xs leading-5 text-[#77736d]">{c.detail}</p>
      </article>)}
    </div>
    <div className="flex flex-col gap-2 rounded-xl border border-[#c58a5a]/25 bg-[#a96f43]/10 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div><p className="text-sm font-semibold text-[#f2f0eb]">Resultado do período</p><p className="text-xs text-[#aaa69e]">Receitas − estornos − despesas − comissões</p></div>
      <p className={`text-2xl font-bold tabular-nums ${(r?.result??0)>=0?'text-emerald-300':'text-rose-300'}`}>{r?brl(r.result):'—'}</p>
    </div>
    <p className="text-xs leading-5 text-[#77736d]">A DRE considera a data do atendimento para receitas antigas e comissões, a data de competência dos novos títulos e a data do lançamento para receitas/despesas avulsas. O saldo de caixa é apresentado separadamente no painel financeiro.</p>
  </section>;
}
