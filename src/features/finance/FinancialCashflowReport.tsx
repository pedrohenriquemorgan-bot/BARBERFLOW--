import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { brl } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';

const schema=z.object({from:z.string(),to:z.string(),cash_in:z.coerce.number(),refunds:z.coerce.number(),cash_out:z.coerce.number(),net_cashflow:z.coerce.number()});
const firstDay=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;
const nextMonth=(s:string)=>{const [y,m]=s.split('-').map(Number);return `${m===12?y!+1:y!}-${String(m===12?1:m!+1).padStart(2,'0')}-01`;};
const input='min-h-10 rounded-xl border border-[#484a4b] bg-[#252728] px-3 text-sm text-[#f2f0eb] outline-none focus:border-[#c58a5a]';

export function FinancialCashflowReport(){
 const {active}=useBarbershops(); const shopId=active?.barbershop.id??'';
 const [from,setFrom]=useState(firstDay(new Date())); const [to,setTo]=useState(nextMonth(firstDay(new Date())));
 const query=useQuery({queryKey:['financial-cashflow-period',shopId,from,to],enabled:Boolean(shopId&&active?.membership.role==='owner'&&from&&to>from),queryFn:async()=>{
  const {data,error}=await supabase.rpc('financial_cashflow_summary' as never,{p_barbershop_id:shopId,p_from:from,p_to:to} as never);
  if(error)throw error;return schema.parse(data);
 }});
 const r=query.data;
 return <section className="space-y-4 rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 sm:p-6" aria-labelledby="cashflow-heading">
  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
   <div><p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#d6a77e]">Dinheiro realizado</p><h2 id="cashflow-heading" className="mt-1 text-xl font-bold text-[#f2f0eb]">Fluxo de caixa</h2><p className="mt-1 text-sm text-[#918d85]">Entradas e saídas efetivamente registradas no período.</p></div>
   <div className="grid grid-cols-2 gap-2">
    <label className="space-y-1 text-xs text-[#aaa69e]">Início<input type="date" aria-label="Início do fluxo de caixa" className={input+' block w-full'} value={from} onChange={e=>setFrom(e.target.value)}/></label>
    <label className="space-y-1 text-xs text-[#aaa69e]">Fim (exclusivo)<input type="date" aria-label="Fim do fluxo de caixa" className={input+' block w-full'} value={to} onChange={e=>setTo(e.target.value)}/></label>
   </div>
  </div>
  {to<=from?<Alert>O fim do período precisa ser posterior ao início.</Alert>:null}
  {query.isError?<Alert>Não foi possível calcular o fluxo de caixa. Confirme se a migration do relatório já foi instalada.</Alert>:null}
  {query.isLoading?<p className="text-sm text-[#918d85]">Calculando fluxo de caixa…</p>:null}
  <div className="grid gap-3 sm:grid-cols-3">
   <article className="rounded-xl border border-[#343637] bg-[#222425] p-4"><p className="text-xs text-[#aaa69e]">Entradas recebidas</p><p className="mt-3 text-xl font-bold text-emerald-300">{r?brl(r.cash_in):'—'}</p></article>
   <article className="rounded-xl border border-[#343637] bg-[#222425] p-4"><p className="text-xs text-[#aaa69e]">Saídas pagas</p><p className="mt-3 text-xl font-bold text-rose-300">{r?brl(r.cash_out+r.refunds):'—'}</p><p className="mt-1 text-xs text-[#77736d]">Inclui estornos de receitas</p></article>
   <article className="rounded-xl border border-[#343637] bg-[#222425] p-4"><p className="text-xs text-[#aaa69e]">Fluxo líquido</p><p className={`mt-3 text-xl font-bold ${(r?.net_cashflow??0)>=0?'text-emerald-300':'text-rose-300'}`}>{r?brl(r.net_cashflow):'—'}</p></article>
  </div>
  <p className="text-xs leading-5 text-[#77736d]">O relatório soma pagamentos antigos, despesas antigas e movimentos do novo livro-caixa. Transferências internas não alteram o fluxo líquido. Títulos em aberto não entram como dinheiro recebido ou pago.</p>
 </section>;
}
