import { Link } from 'react-router-dom';

const benefits = [
  { number: '01', title: 'Agenda em ordem', description: 'Visualize os horários, acompanhe solicitações e saiba o que precisa de confirmação.' },
  { number: '02', title: 'Equipe organizada', description: 'Cadastre profissionais e organize a rotina de cada pessoa da barbearia.' },
  { number: '03', title: 'Serviços e preços', description: 'Mantenha seu catálogo com valores e duração dos atendimentos em um só lugar.' },
  { number: '04', title: 'Visão financeira', description: 'Registre recebimentos e despesas e acompanhe os números da operação.' },
  { number: '05', title: 'Agendamento online', description: 'Compartilhe uma página pública para seus clientes consultarem os serviços e solicitarem horários.' },
  { number: '06', title: 'Link e QR Code', description: 'Divulgue a página da sua barbearia com um link único ou QR Code.' },
];

const steps = [
  ['Conheça', 'Veja a demonstração e entenda como o BarberFlow funciona.'],
  ['Configure', 'Crie sua conta e cadastre os dados da sua barbearia.'],
  ['Experimente', 'Use os recursos durante 7 dias de avaliação.'],
  ['Continue', 'Escolha o ciclo de assinatura para continuar usando a plataforma.'],
];

export function BarberLandingPage() {
  return (
    <main className="min-h-screen bg-[#111111] text-[#E5E5E5]">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#171717]/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/" className="text-xl font-black tracking-[0.16em] text-white">BARBER<span className="text-[#93C5FD]">FLOW</span></Link>
          <nav className="flex items-center gap-3 text-sm">
            <Link to="/demonstracao" className="hidden text-slate-300 transition hover:text-white sm:inline">Demonstração</Link>
            <Link to="/login" className="rounded-xl border border-white/10 px-4 py-2 font-semibold text-slate-300 transition hover:border-white/30 hover:text-white">Entrar</Link>
          </nav>
        </div>
      </header>

      <section className="relative isolate overflow-hidden border-b border-white/10">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-[#2563EB]/20 via-[#1B1B1B] to-[#111111]" />
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-[1.05fr_0.95fr]">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.24em] text-[#93C5FD]">Gestão feita para a rotina da barbearia</p>
            <h1 className="mt-5 max-w-3xl text-4xl font-black leading-tight tracking-tight text-white sm:text-6xl">Menos tempo organizando. Mais clareza para cuidar da sua barbearia.</h1>
            <p className="mt-6 max-w-2xl text-base leading-7 text-slate-300">Agenda, equipe, serviços, agendamentos online e controle financeiro reunidos em uma plataforma. Veja como funciona antes de decidir.</p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link to="/demonstracao" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-white/15 bg-white/5 px-6 text-sm font-bold text-white transition hover:bg-white/10">Ver demonstração</Link>
              <Link to="/cadastro" className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#2563EB] px-6 text-sm font-bold text-white transition hover:bg-blue-500">Experimentar por 7 dias</Link>
            </div>
            <p className="mt-4 text-xs leading-5 text-slate-500">Conheça a plataforma primeiro. O período de avaliação começa após o cadastro da barbearia.</p>
          </div>

          <div className="rounded-[2rem] border border-white/10 bg-[#202020] p-3 shadow-2xl shadow-black/40">
            <div className="rounded-[1.5rem] border border-white/10 bg-[#151515] p-4 sm:p-5">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div><p className="text-xs text-slate-500">PAINEL DE CONTROLE</p><h2 className="mt-1 text-lg font-bold text-white">Visão geral</h2></div>
                <span className="rounded-full border border-blue-400/20 bg-blue-400/10 px-3 py-1 text-[10px] font-bold text-blue-200">EXEMPLO</span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-white/10 bg-[#222222] p-4"><p className="text-xs text-slate-500">Agendamentos hoje</p><p className="mt-2 text-2xl font-bold text-white">18</p><p className="mt-1 text-xs text-blue-200">Agenda organizada</p></div>
                <div className="rounded-2xl border border-white/10 bg-[#222222] p-4"><p className="text-xs text-slate-500">Equipe</p><p className="mt-2 text-2xl font-bold text-white">04</p><p className="mt-1 text-xs text-slate-400">Profissionais</p></div>
              </div>
              <div className="mt-3 rounded-2xl border border-white/10 bg-[#222222] p-4">
                <div className="flex items-center justify-between"><p className="text-sm font-semibold text-white">Próximos horários</p><span className="text-xs text-slate-500">Hoje</span></div>
                <div className="mt-4 space-y-3">
                  {[
                    ['09:00', 'Corte tradicional', 'Confirmado'],
                    ['09:45', 'Corte + barba', 'Aguardando'],
                    ['10:30', 'Barba', 'Confirmado'],
                  ].map(([time, service, status]) => (
                    <div key={time} className="flex items-center gap-3 border-t border-white/5 pt-3">
                      <span className="w-12 text-sm font-bold text-blue-200">{time}</span>
                      <span className="flex-1 text-sm text-slate-200">{service}</span>
                      <span className="text-[10px] text-slate-500">{status}</span>
                    </div>
                  ))}
                </div>
              </div>
              <p className="mt-3 text-center text-[10px] text-slate-600">Prévia ilustrativa · dados fictícios</p>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#93C5FD]">O que muda na rotina</p>
          <h2 className="mt-3 text-3xl font-black text-white sm:text-4xl">Sua operação conectada em um só lugar.</h2>
          <p className="mt-4 text-sm leading-7 text-slate-400">Em vez de espalhar informações por conversas, anotações e planilhas, reúna os processos principais em um painel pensado para barbearias.</p>
        </div>
        <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {benefits.map((benefit) => (
            <article key={benefit.number} className="rounded-2xl border border-white/10 bg-[#1D1D1D] p-6 transition hover:border-blue-400/30">
              <span className="text-xs font-bold tracking-[0.2em] text-[#93C5FD]">{benefit.number}</span>
              <h3 className="mt-4 text-lg font-bold text-white">{benefit.title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-400">{benefit.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-white/10 bg-[#191919] px-4 py-16 sm:px-6">
        <div className="mx-auto max-w-7xl">
          <div className="max-w-2xl"><p className="text-xs font-bold uppercase tracking-[0.2em] text-[#93C5FD]">Comece sem compromisso</p><h2 className="mt-3 text-3xl font-black text-white sm:text-4xl">Veja, configure e experimente.</h2></div>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map(([title, description], index) => (
              <div key={title} className="rounded-2xl border border-white/10 bg-[#222222] p-5">
                <span className="text-xs font-bold text-[#93C5FD]">0{index + 1}</span>
                <h3 className="mt-3 font-bold text-white">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-400">{description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="plano" className="mx-auto max-w-5xl px-4 py-16 text-center sm:px-6">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#93C5FD]">Plano único</p>
        <h2 className="mt-3 text-3xl font-black text-white sm:text-4xl">Experimente por 7 dias. Depois, escolha como continuar.</h2>
        <p className="mt-5 text-5xl font-black text-white">R$ 39,99<span className="text-base font-semibold text-slate-400"> / mês</span></p>
        <p className="mt-3 text-sm leading-6 text-slate-400">Um plano com os recursos principais da plataforma. Também há opções de cobrança trimestral e anual na contratação.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Link to="/demonstracao" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-white/15 px-6 text-sm font-bold text-white transition hover:bg-white/5">Explorar demonstração</Link>
          <Link to="/cadastro" className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#2563EB] px-6 text-sm font-bold text-white transition hover:bg-blue-500">Começar teste gratuito</Link>
        </div>
        <p className="mt-4 text-xs text-slate-600">A assinatura só é cobrada quando você escolher uma forma de pagamento após conhecer e experimentar a plataforma.</p>
      </section>

      <footer className="border-t border-white/10 px-4 py-7 text-center text-xs text-slate-600">BarberFlow · Sua arte merece uma gestão à altura.</footer>
    </main>
  );
}
