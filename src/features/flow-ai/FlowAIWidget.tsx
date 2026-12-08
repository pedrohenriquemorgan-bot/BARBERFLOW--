import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { supabase } from '@/shared/lib/supabase';

type ChatMessage={role:'user'|'assistant';content:string};
const responseSchema=z.object({conversationId:z.string().uuid(),answer:z.string()});

export function FlowAIWidget(){
 const {active}=useBarbershops();const location=useLocation();const navigate=useNavigate();
 const [messages,setMessages]=useState<ChatMessage[]>([{role:'assistant',content:'Sou o Flow.IA. Posso analisar os indicadores financeiros disponíveis da sua barbearia e ajudar a interpretar os números. Nesta versão, meu acesso é somente de leitura.'}]);
 const [conversationId,setConversationId]=useState<string>();const [draft,setDraft]=useState('');const [sending,setSending]=useState(false);const [error,setError]=useState('');
 useEffect(()=>{setConversationId(undefined);setMessages([{role:'assistant',content:'Sou o Flow.IA. Posso analisar os indicadores financeiros disponíveis da sua barbearia e ajudar a interpretar os números. Nesta versão, meu acesso é somente de leitura.'}]);},[active?.barbershop.id]);
 const isOpen=location.pathname==='/flow-ia';const isOwner=active?.membership.role==='owner';
 if(!isOwner)return null;
 async function send(e:FormEvent){
  e.preventDefault();const message=draft.trim();if(!message||sending||!active)return;
  setDraft('');setError('');setMessages(old=>[...old,{role:'user',content:message}]);setSending(true);
  try{
   const {data,error:invokeError}=await supabase.functions.invoke('flow-ai',{body:{barbershopId:active.barbershop.id,conversationId,message}});
   if(invokeError)throw invokeError;
   const parsed=responseSchema.parse(data);setConversationId(parsed.conversationId);setMessages(old=>[...old,{role:'assistant',content:parsed.answer}]);
  }catch(err){
   const text=err instanceof Error?err.message:'Falha ao consultar o Flow.IA.';
   setError(text.includes('flow_ai_not_configured')?'O Flow.IA ainda não foi configurado no servidor.':text.includes('FunctionsHttpError')?'Não foi possível conectar ao Flow.IA. Verifique se a função foi publicada e configurada.':'Não foi possível obter uma resposta. Tente novamente.');
  }finally{setSending(false);}
 }
 if(!isOpen)return <button type="button" onClick={()=>navigate('/flow-ia')} className="fixed bottom-24 right-5 z-40 flex min-h-14 items-center gap-3 rounded-full border border-[#c58a5a]/40 bg-[#242424] px-5 text-sm font-semibold text-[#f2f0eb] shadow-2xl shadow-black/40 transition hover:border-[#c58a5a] hover:bg-[#303030] lg:bottom-7" aria-label="Abrir Flow.IA"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#c58a5a] text-sm font-black text-[#171717]">F</span>Flow.IA</button>;
 return <div className="fixed inset-0 z-[60] flex flex-col bg-[#151617] text-[#eeeae2]">
  <header className="flex min-h-16 items-center justify-between border-b border-white/10 bg-[#202223] px-4 sm:px-8"><div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#c58a5a] font-black text-[#171717]">F</span><div><p className="font-semibold">Flow.IA</p><p className="text-xs text-[#99958d]">{active?.barbershop.name} · Assistente financeiro</p></div></div><button type="button" onClick={()=>navigate('/app')} className="rounded-xl border border-white/10 px-3 py-2 text-sm text-[#c8c3ba] hover:bg-white/5">Fechar</button></header>
  <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col overflow-hidden px-4 py-5 sm:px-8">
   <div className="mb-4 rounded-xl border border-[#c58a5a]/20 bg-[#292725] px-4 py-3 text-xs leading-5 text-[#c8c0b4]">Modo somente leitura. O Flow.IA consulta indicadores financeiros da barbearia ativa. Não realiza pagamentos, alterações ou outras operações.</div>
   <div className="flex-1 space-y-4 overflow-y-auto pb-4" aria-live="polite">{messages.map((m,i)=><div key={i} className={m.role==='user'?'ml-auto max-w-[90%] rounded-2xl rounded-br-sm bg-[#343637] px-4 py-3 text-sm leading-6 text-[#f0ede6]':'mr-auto max-w-[95%] rounded-2xl rounded-bl-sm border border-white/10 bg-[#222526] px-4 py-3 text-sm leading-6 text-[#ded9d0]'}><p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#c58a5a]">{m.role==='user'?'Você':'Flow.IA'}</p><p className="whitespace-pre-wrap">{m.content}</p></div>)}{sending?<div className="text-sm text-[#9a958c]">Flow.IA está analisando os indicadores…</div>:null}</div>
   {error?<p role="alert" className="mb-3 rounded-xl border border-red-400/20 bg-red-400/10 px-3 py-2 text-xs text-red-200">{error}</p>:null}
   <form onSubmit={send} className="flex items-end gap-2 border-t border-white/10 pt-4"><textarea value={draft} onChange={e=>setDraft(e.target.value)} maxLength={5000} rows={2} placeholder="Pergunte sobre o caixa, DRE ou desempenho financeiro…" className="min-h-12 flex-1 resize-y rounded-xl border border-white/10 bg-[#242728] px-4 py-3 text-sm text-[#eeeae2] outline-none placeholder:text-[#77736d] focus:border-[#c58a5a]" /><button type="submit" disabled={sending||!draft.trim()} className="min-h-12 rounded-xl bg-[#c58a5a] px-5 text-sm font-bold text-[#171717] disabled:cursor-not-allowed disabled:opacity-40">{sending?'Enviando…':'Enviar'}</button></form>
   <p className="pt-2 text-center text-[10px] text-[#77736d]">As respostas podem conter erros. Confira os números no painel financeiro.</p>
  </main>
 </div>;
}
