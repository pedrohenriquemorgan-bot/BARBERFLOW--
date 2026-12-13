import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { brl } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';

const schema=z.object({from:z.string(),to:z.string(),professionals:z.array(z.object({professional_id:z.string().uuid(),name:z.string(),revenue:z.number(),commission:z.number(),contribution:z.number()}))});
const first=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;
const next=(s:string)=>{const [y,m]=s.split('-').map(Number);return `${m===12?y!+1:y!}-${String(m===12?1:m!+1).padStart(2,'0')}-01`;};
const field='min-h-10 rounded-xl border border-[#484a4b] bg-[#252728] px-3 text-sm text-[#f2f0eb] outline-none focus:border-[#c58a5a]';

export function FinancialProfitabilityReport(){
 const {active}=useBarbershops();const shopId=active?.barbershop.id??'';
 const [from,setFrom]=useState(first(new Date()));const [to,setTo]=useState(next(first(new Date())));
 const query=useQuery({queryKey:['financial-profitability',shopId,from,to],enabled:Boolean(shopId&&active?.membership.role==='owner'&&to>from),queryFn:async()=>{
  const {data,error}=await supabase.rpc('financial_profitability_by_professional' as never,{p_barbershop_id:shopId,p_from:from,p_to:to} as never);
  if(error)throw error;return schema.parse(data);
 }});
 return <section className="space-y-4 rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 sm:p-6" aria-labelledby="profitability-heading">
  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#d6a77e]">Desempenho da equipe</p><h2 id="profitability-heading" className="mt-1 text-xl font-bold text-[#f2f0eb]">Receita e comissão por profissional</h2><p className="mt-1 text-sm text-[#918d85]">Compare o faturamento atribuído e o custo de comissão.</p></div><div className="grid grid-cols-2 gap-2"><label className="space-y-1 text-xs text-[#aaa69e]">Início<input type="date" className={field+' block w-full'} value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="space-y-1 text-xs text-[#aaa69e]">Fim (exclusivo)<input type="date" className={field+' block w-full'} value={to} onChange={e=>setTo(e.target.value)}/></label></div></div>
  {to<=from?<Alert>O fim do período precisa ser posterior ao início.</Alert>:null}
  {query.isError?<Alert>Não foi possível carregar o relatório. Confirme se a migration de rentabilidade foi instalada.</Alert>:null}
  {query.isLoading?<p className="text-sm text-[#918d85]">Calculando desempenho…</p>:null}
  <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm"><thead className="text-xs text-[#918d85]"><tr><th className="py-3 pr-3">Profissional</th><th className="py-3 pr-3 text-right">Receita</th><th className="py-3 pr-3 text-right">Comissão</th><th className="py-3 text-right">Contribuição</th></tr></thead><tbody>{(query.data?.professionals??[]).map(p=><tr key={p.professional_id} className="border-t border-[#343637]"><td className="py-3 pr-3 font-medium text-[#e9e6df]">{p.name}</td><td className="py-3 pr-3 text-right tabular-nums text-emerald-300">{brl(p.revenue)}</td><td className="py-3 pr-3 text-right tabular-nums text-amber-200">{brl(p.commission)}</td><td className="py-3 text-right tabular-nums text-[#f2f0eb]">{brl(p.contribution)}</td></tr>)}</tbody></table></div>
  {query.data?.professionals.length===0?<p className="rounded-xl border border-dashed border-[#3a3c3d] p-4 text-sm text-[#918d85]">Sem receitas ou comissões atribuídas no período.</p>:null}
  <p className="text-xs leading-5 text-[#77736d]">Contribuição é receita menos comissão do profissional. Não representa lucro líquido: despesas gerais, impostos e outros custos não são rateados por profissional.</p>
 </section>;
}
