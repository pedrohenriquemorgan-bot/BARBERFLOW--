import { useState } from 'react';
import { Link } from 'react-router-dom';

const tabs = ['Agenda', 'Equipe', 'Serviços', 'Financeiro'] as const;
type Tab = (typeof tabs)[number];

const appointments = [
  { time: '09:00', client: 'Marcos Silva', service: 'Corte tradicional', professional: 'André', status: 'Confirmado' },
  { time: '09:45', client: 'Lucas Mendes', service: 'Corte + barba', professional: 'Rafael', status: 'Aguardando' },
  { time: '10:30', client: 'Rafael Costa', service: 'Barba', professional: 'André', status: 'Confirmado' },
  { time: '11:15', client: 'Bruno Lima', service: 'Degradê', professional: 'Caio', status: 'Confirmado' },
];

function AgendaPreview() {
  return (
    <div className="space-y-3">
      {appointments.map((item) => (
        <article key={item.time} className="grid gap-3 rounded-xl border border-white/10 bg-[#202020] p-4 sm:grid-cols-[72px_1fr_auto] sm:items-center">
          <p className="text-lg font-bold text-blue-200">{item.time}</p>
          <div><p className="font-semibold text-white">{item.client}</p><p className="mt-1 text-xs text-slate-400">{item.service} · {item.professional}</p></div>
          <span className={item.status === 'Confirmado' ? 'w-fit rounded-full bg-emerald-400/10 px-3 py-1 text-xs text-emerald-200' : 'w-fit rounded-full bg-amber-400/10 px-3 py-1 text-xs text-amber-200'}>{item.status}</span>
        </article>
      ))}
    </div>
  );
}

function TeamPreview() {
  const team: Array<[string, string, string, string]> = [
    ['André Oliveira', 'Barbeiro', '08:00–18:00', 'Disponível'],
    ['Rafael Souza', 'Barbeiro', '09:00–19:00', 'Em atendimento'],
    ['Caio Martins', 'Barbeiro', '10:00–20:00', 'Disponível'],
  ];
  return <div className="grid gap-3 md:grid-cols-3">{team.map(([name, role, hours, status]) => <article key={name} className="rounded-xl border border-white/10 bg-[#202020] p-5"><div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#303030] text-lg font-bold text-blue-200">{name.split(' ').map((part) => part[0]).slice(0,2).join('')}</div><h3 className="mt-4 font-semibold text-white">{name}</h3><p className="mt-1 text-xs text-slate-500">{role}</p><p className="mt-4 text-sm text-slate-300">{hours}</p><span className="mt-3 inline-flex rounded-full bg-white/5 px-3 py-1 text-xs text-slate-400">{status}</span></article>)}</div>;
}

function ServicesPreview() {
  const services = [
    ['Corte tradicional', '30 min', 'R$ 35,00'],
    ['Barba', '25 min', 'R$ 25,00'],
    ['Corte + barba', '50 min', 'R$ 55,00'],
    ['Degradê', '40 min', 'R$ 40,00'],
  ];
  return <div className="overflow-hidden rounded-xl border border-white/10"><div className="grid grid-cols-[1fr_80px_100px] bg-[#202020] px-4 py-3 text-xs font-semibold text-slate-400"><span>Serviço</span><span>Duração</span><span className="text-right">Preço</span></div>{services.map(([name, duration, price]) => <div key={name} className="grid grid-cols-[1fr_80px_100px] border-t border-white/5 px-4 py-4 text-sm"><span className="font-medium text-white">{name}</span><span className="text-slate-400">{duration}</span><span className="text-right text-blue-200">{price}</span></div>)}</div>;
}

function FinancePreview() {
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {[['Receita ilustrativa', 'R$ 2.480,00'], ['Despesas', 'R$ 620,00'], ['Saldo do período', 'R$ 1.860,00']].map(([label, value]) => <article key={label} className="rounded-xl border border-white/10 bg-[#202020] p-5"><p className="text-xs text-slate-500">{label}</p><p className="mt-3 text-2xl font-bold text-white">{value}</p></article>)}
      </div>
      <div className="rounded-xl border border-white/10 bg-[#202020] p-5"><h3 className="font-semibold text-white">Resumo do período</h3><div className="mt-5 space-y-4"><div><div className="mb-2 flex justify-between text-xs"><span className="text-slate-400">Atendimentos concluídos</span><span className="text-slate-200">62</span></div><div className="h-2 rounded-full bg-[#343434]"><div className="h-2 w-[78%] rounded-full bg-blue-400"/></div></div><div><div className="mb-2 flex justify-between text-xs"><span className="text-slate-400">Despesas registradas</span><span className="text-slate-200">R$ 620,00</span></div><div className="h-2 rounded-full bg-[#343434]"><div className="h-2 w-[34%] rounded-full bg-slate-400"/></div></div></div></div>
    </div>
  );
}

export function DemoPage() {
  const [tab, setTab] = useState<Tab>('Agenda');

  return (
    <main className="min-h-screen bg-[#111111] text-[#E5E5E5]">
      <header className="border-b border-white/10 bg-[#191919]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/sou-barbeiro" className="text-xl font-black tracking-[0.16em] text-white">BARBER<span className="text-blue-300">FLOW</span></Link>
          <Link to="/cadastro" className="rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-500">Experimentar 7 dias</Link>
        </div>
      </header>

      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-300">Demonstração interativa</p><h1 className="mt-3 text-3xl font-black text-white sm:text-4xl">Veja o BarberFlow em funcionamento.</h1><p className="mt-4 max-w-2xl text-sm leading-7 text-slate-400">Explore uma prévia das áreas principais. Os nomes, valores e horários desta tela são fictícios e servem apenas para demonstrar a experiência.</p></div>
          <span className="w-fit rounded-full border border-blue-300/20 bg-blue-300/10 px-3 py-1.5 text-xs font-semibold text-blue-200">Ambiente demonstrativo</span>
        </div>

        <div className="mt-9 overflow-hidden rounded-3xl border border-white/10 bg-[#1A1A1A] shadow-2xl shadow-black/30">
          <div className="flex flex-col gap-4 border-b border-white/10 bg-[#202020] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div><p className="text-xs text-slate-500">BARBEARIA EXEMPLO</p><h2 className="mt-1 text-lg font-bold text-white">Painel de gestão</h2></div>
            <div className="flex flex-wrap gap-2">{tabs.map((item) => <button key={item} type="button" onClick={() => setTab(item)} className={tab === item ? 'rounded-xl bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white' : 'rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-slate-400 transition hover:text-white'}>{item}</button>)}</div>
          </div>
          <div className="p-4 sm:p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-xl font-bold text-white">{tab === 'Agenda' ? 'Agenda de hoje' : tab === 'Equipe' ? 'Profissionais' : tab === 'Serviços' ? 'Catálogo de serviços' : 'Visão financeira'}</h3><p className="mt-1 text-xs text-slate-500">Prévia com dados ilustrativos</p></div><span className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-400">Exemplo · dia demonstrativo</span></div>
            {tab === 'Agenda' ? <AgendaPreview/> : null}
            {tab === 'Equipe' ? <TeamPreview/> : null}
            {tab === 'Serviços' ? <ServicesPreview/> : null}
            {tab === 'Financeiro' ? <FinancePreview/> : null}
          </div>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <article className="rounded-2xl border border-white/10 bg-[#1C1C1C] p-5"><h3 className="font-semibold text-white">Mais organização</h3><p className="mt-2 text-sm leading-6 text-slate-400">Informações de agenda, equipe e serviços reunidas em um único painel.</p></article>
          <article className="rounded-2xl border border-white/10 bg-[#1C1C1C] p-5"><h3 className="font-semibold text-white">Mais autonomia para o cliente</h3><p className="mt-2 text-sm leading-6 text-slate-400">Uma página pública permite consultar a barbearia e solicitar agendamentos online.</p></article>
          <article className="rounded-2xl border border-white/10 bg-[#1C1C1C] p-5"><h3 className="font-semibold text-white">Mais clareza na gestão</h3><p className="mt-2 text-sm leading-6 text-slate-400">Acompanhe registros financeiros e a rotina operacional com menos ferramentas separadas.</p></article>
        </div>

        <div className="mt-10 rounded-3xl border border-blue-400/20 bg-blue-400/5 p-6 text-center sm:p-9">
          <h2 className="text-2xl font-bold text-white">Agora que você viu a experiência, experimente na sua barbearia.</h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-slate-400">Crie sua conta, configure o estabelecimento e use o BarberFlow por 7 dias antes de escolher a assinatura.</p>
          <Link to="/cadastro" className="mt-6 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#2563EB] px-6 text-sm font-bold text-white transition hover:bg-blue-500">Começar teste gratuito</Link>
        </div>
      </section>
      <footer className="border-t border-white/10 px-4 py-6 text-center text-xs text-slate-600">BarberFlow · Demonstração ilustrativa, sem dados reais</footer>
    </main>
  );
}
