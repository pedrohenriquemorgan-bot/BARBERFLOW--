import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { brl } from '@/shared/lib/format';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';

const goalsSchema=z.array(z.object({id:z.string().uuid(),goal_kind:z.enum(['income','expense_limit','profit']),period_start:z.string(),target_amount:z.number(),notes:z.string().nullable()}));
const dateMonth=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`;
const nextMonth=(s:string)=>{const [y,m]=s.split('-').map(Number);return `${m===12?y+1:y}-${String(m===12?1:m+1).padStart(2,'0')}-01`;};
const field='min-h-11 w-full rounded-xl border border-[#484a4b] bg-[#252728] px-3 text-sm text-[#f2f0eb] outline-none focus:border-[#c58a5a]';

export function FinancialGoals(){
 const {active}=useBarbershops();const shopId=active?.barbershop.id??'';const qc=useQueryClient();
 const [kind,setKind]=useState<'income'|'expense_limit'|'profit'>('income');
 const [month,setMonth]=useState(dateMonth(new Date()));const [amount,setAmount]=useState('');
 const goals=useQuery({queryKey:['financial-goals',shopId],enabled:Boolean(shopId&&active?.membership.role==='owner'),queryFn:async()=>{
  const {data,error}=await supabase.from('financial_goals').select('id,goal_kind,period_start,target_amount,notes').eq('barbershop_id',shopId).order('period_start',{ascending:false}).limit(36);
  if(error)throw error;return goalsSchema.parse(data);
 }});
 const save=useMutation({mutationFn:async()=>{
  const {error}=await supabase.rpc('financial_save_goal' as never,{p_barbershop_id:shopId,p_goal_kind:kind,p_period_start:month+'-01',p_target_amount:Number(amount.replace(',','.')),p_notes:null} as never);
  if(error)throw error;
 },onSuccess:async()=>{setAmount('');await qc.invalidateQueries({queryKey:['financial-goals',shopId]});}});
 const labels={income:'Meta de receita',expense_limit:'Limite de despesas',profit:'Meta de lucro'};
 return <section className="space-y-4 rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5 sm:p-6" aria-labelledby="goals-title">
  <div><p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#d6a77e]">Planejamento</p><h2 id="goals-title" className="mt-1 text-xl font-bold text-[#f2f0eb]">Metas financeiras</h2><p className="mt-1 text-sm text-[#918d85]">Defina objetivos mensais e acompanhe o histórico de metas.</p></div>
  {goals.isError||save.isError?<Alert>Não foi possível carregar ou salvar as metas. Confirme se a migration de metas foi instalada.</Alert>:null}
  <form className="grid gap-3 rounded-xl border border-[#343637] bg-[#222425] p-4 sm:grid-cols-3" onSubmit={e=>{e.preventDefault();save.mutate();}}>
   <label className="space-y-1 text-xs text-[#aaa69e]">Tipo de meta<select className={field} value={kind} onChange={e=>setKind(e.target.value as typeof kind)}>{Object.entries(labels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
   <label className="space-y-1 text-xs text-[#aaa69e]">Mês<input type="month" className={field} value={month.slice(0,7)} onChange={e=>setMonth(e.target.value+'-01')}/></label>
   <label className="space-y-1 text-xs text-[#aaa69e]">Valor alvo (R$)<input required min="0.01" step="0.01" inputMode="decimal" className={field} value={amount} onChange={e=>setAmount(e.target.value)} placeholder="Ex.: 15000,00"/></label>
   <Button type="submit" loading={save.isPending} disabled={!amount||Number(amount.replace(',','.'))<=0} className="sm:col-span-3">Salvar meta</Button>
  </form>
  <div className="grid gap-3 md:grid-cols-2">
   {(goals.data??[]).map(g=><article key={g.id} className="rounded-xl border border-[#343637] bg-[#222425] p-4">
    <div className="flex items-center justify-between gap-3"><p className="text-sm font-semibold text-[#e9e6df]">{labels[g.goal_kind]}</p><span className="text-xs text-[#918d85]">{new Date(g.period_start+'T12:00:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'})}</span></div>
    <p className="mt-3 text-xl font-bold text-[#d6a77e]">{brl(g.target_amount)}</p>
   </article>)}
  </div>
  {goals.isLoading?<p className="text-sm text-[#918d85]">Carregando metas…</p>:null}
  {goals.data?.length===0?<p className="rounded-xl border border-dashed border-[#3a3c3d] p-4 text-sm text-[#918d85]">Nenhuma meta definida ainda.</p>:null}
  <p className="text-xs leading-5 text-[#77736d]">As metas são registradas por mês e por barbearia. O acompanhamento de realizado versus meta será ativado junto da consolidação da DRE e do fluxo de caixa.</p>
 </section>;
}
