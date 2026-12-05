import { Link } from 'react-router-dom';

const benefits = [
  ['Agendamento online', 'Seus clientes consultam horários e enviam solicitações pela página da barbearia.'],
  ['Agenda organizada', 'Acompanhe solicitações, confirmações e horários dos profissionais.'],
  ['Equipe e catálogo', 'Organize profissionais, serviços, preços e duração dos atendimentos.'],
  ['Controle financeiro', 'Registre pagamentos e despesas e acompanhe os resultados da operação.'],
  ['Página da barbearia', 'Tenha um endereço público para divulgar seus serviços e receber agendamentos.'],
];

export function BarberLandingPage() {
  return (
    <main className="min-h-screen bg-[#101112] text-slate-100">
      <header className="border-b border-white/10 bg-[#17191a]/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
          <Link to="/" className="text-xl font-black tracking-[0.16em] text-white">BARBER<span className="text-[#c58a5a]">FLOW</span></Link>
          <div className="flex items-center gap-3"><Link to="/" className="text-sm text-slate-400 hover:text-white">Sou cliente</Link><Link to="/login" className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-slate-300 hover:text-white">Entrar</Link></div>
        </div>
      </header>
      <section className="relative isolate overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-[#a96f43]/25 via-[#17191a] to-[#101112]"/>
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-28">
          <p className="text-xs font-bold uppercase tracking-[0.24em] text-[#d6a77e]">Para proprietários e profissionais</p>
          <h1 className="mt-4 max-w-4xl text-4xl font-black leading-tight tracking-tight text-white sm:text-6xl">Sua barbearia mais organizada.<br/><span className="text-[#d6a77e]">Sua gestão em um só lugar.</span></h1>
          <p className="mt-6 max-w-2xl text-base leading-7 text-slate-300">O BarberFlow reúne agendamentos, equipe, catálogo e financeiro em uma plataforma feita para a rotina de barbearias.</p>
          <a href="#plano" className="mt-9 inline-flex min-h-12 items-center rounded-xl bg-[#a96f43] px-6 text-sm font-bold text-white transition hover:bg-[#bd8052]">Conhecer o plano <span className="ml-2">↓</span></a>
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {benefits.map(([title, description], index) => <article key={title} className="rounded-2xl border border-white/10 bg-[#1b1d1e] p-6"><span className="text-xs font-bold tracking-[0.2em] text-[#c58a5a]">0{index + 1}</span><h2 className="mt-4 text-lg font-bold text-white">{title}</h2><p className="mt-2 text-sm leading-6 text-slate-400">{description}</p></article>)}
        </div>
      </section>
      <section id="plano" className="border-y border-white/10 bg-[#17191a] px-4 py-16 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#d6a77e]">Plano único</p>
          <h2 className="mt-3 text-3xl font-black text-white">Tudo em um só lugar.</h2>
          <p className="mt-5 text-5xl font-black text-[#f0d8c1]">R$ 39,99<span className="text-base font-semibold text-slate-400"> / mês</span></p>
          <p className="mt-4 text-sm text-slate-400">Sem período de teste gratuito. A gestão operacional é liberada após a confirmação da assinatura.</p>
          <div className="mt-8 rounded-2xl border border-amber-400/20 bg-amber-400/5 p-5 text-left">
            <p className="font-semibold text-amber-100">Cadastro de novos estabelecimentos em preparação</p>
            <p className="mt-2 text-sm leading-6 text-slate-400">Estamos finalizando o fluxo seguro de contratação e ativação automática. A opção de cadastrar e contratar ficará disponível assim que essa etapa estiver concluída.</p>
          </div>
          <Link to="/" className="mt-7 inline-flex min-h-11 items-center text-sm font-semibold text-[#e0b58f] hover:text-white">Voltar para encontrar uma barbearia</Link>
        </div>
      </section>
      <footer className="px-4 py-6 text-center text-xs text-slate-600">BarberFlow · Gestão para barbearias</footer>
    </main>
  );
}
