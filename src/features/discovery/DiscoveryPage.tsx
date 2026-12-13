import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { publicApi } from '@/features/booking/publicApi';

export function DiscoveryPage() {
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const shops = useQuery({
    queryKey: ['public-barbershop-discovery', submittedQuery],
    queryFn: () => publicApi.discover(submittedQuery),
  });

  return (
    <main className="min-h-screen bg-[#101112] text-slate-100">
      <header className="border-b border-white/10 bg-[#17191a]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/" className="text-xl font-black tracking-[0.16em] text-white">BARBER<span className="text-[#c58a5a]">FLOW</span></Link>
          <nav className="flex items-center gap-3 text-sm">
            <Link to="/cliente" className="font-semibold text-xs text-slate-300 hover:text-white sm:text-sm">Minha área</Link>
            <Link to="/sou-barbeiro" className="font-semibold text-xs text-[#e0b58f] hover:text-white sm:text-sm">Tenho uma barbearia</Link>
            <Link to="/barbeiro/entrar" className="font-semibold text-xs text-slate-300 hover:text-white sm:text-sm">Sou barbeiro</Link>
            <Link to="/login" className="rounded-xl border border-white/10 px-4 py-2 font-medium text-slate-300 hover:border-[#c58a5a]/50 hover:text-white">Entrar</Link>
          </nav>
        </div>
      </header>

      <section className="relative isolate overflow-hidden border-b border-white/10">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-[#a96f43]/25 via-[#17191a] to-[#101112]" />
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24">
          <p className="text-xs font-bold uppercase tracking-[0.24em] text-[#d6a77e]">Sua próxima experiência começa aqui</p>
          <h1 className="mt-4 max-w-3xl text-4xl font-black leading-tight tracking-tight text-white sm:text-6xl">Encontre uma barbearia.<br/><span className="text-[#d6a77e]">Agende sem complicação.</span></h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-slate-300">Descubra barbearias, compare serviços e escolha um horário. Sem criar conta e sem precisar fazer login.</p>

          <form onSubmit={(event) => { event.preventDefault(); setSubmittedQuery(query.trim()); }} className="mt-9 flex max-w-2xl flex-col gap-3 rounded-2xl border border-white/10 bg-[#1c1f20]/90 p-3 shadow-2xl shadow-black/30 sm:flex-row">
            <label className="flex min-h-12 flex-1 items-center gap-3 px-3">
              <span className="text-[#d6a77e]">⌕</span>
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Digite o nome da barbearia ou cidade" aria-label="Buscar barbearia ou cidade" className="w-full bg-transparent text-sm text-white outline-none placeholder:text-slate-500"/>
            </label>
            <button type="submit" className="min-h-12 rounded-xl bg-[#a96f43] px-7 text-sm font-bold text-white transition hover:bg-[#bd8052]">Buscar barbearias</button>
          </form>
          <p className="mt-3 text-xs text-slate-500">Pesquise por nome, cidade ou estado.</p>
          <p className="mt-4 text-sm text-slate-400">Quer guardar seu histórico e acompanhar seus atendimentos? <Link to="/cliente/cadastro" className="font-semibold text-[#e0b58f] hover:text-white">Crie sua conta gratuita</Link> — opcional para agendar.</p>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><p className="text-xs font-bold uppercase tracking-[0.2em] text-[#c58a5a]">Descubra</p><h2 className="mt-2 text-2xl font-bold text-white">{submittedQuery ? `Resultados para “${submittedQuery}”` : 'Barbearias disponíveis'}</h2></div>
          <span className="text-xs text-slate-500">Somente estabelecimentos ativos no BarberFlow</span>
        </div>

        {shops.isLoading ? <p className="mt-8 rounded-2xl border border-white/10 bg-[#1b1d1e] p-6 text-sm text-slate-400">Buscando barbearias…</p> : null}
        {shops.isError ? <div className="mt-8 rounded-2xl border border-amber-400/20 bg-amber-400/5 p-6"><p className="font-semibold text-amber-100">Não foi possível carregar as barbearias.</p><p className="mt-2 text-sm text-slate-400">A busca pública precisa estar habilitada no servidor. Tente novamente depois que a atualização da plataforma for aplicada.</p></div> : null}
        {shops.data && shops.data.barbershops.length === 0 ? <div className="mt-8 rounded-2xl border border-dashed border-white/15 p-8 text-center"><p className="font-semibold text-slate-200">Nenhuma barbearia encontrada.</p><p className="mt-2 text-sm text-slate-500">Tente pesquisar por outro nome ou cidade.</p></div> : null}

        {shops.data && shops.data.barbershops.length > 0 ? (
          <div className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {shops.data.barbershops.map((shop) => (
              <article key={shop.id} className="group overflow-hidden rounded-2xl border border-white/10 bg-[#1b1d1e] transition hover:-translate-y-1 hover:border-[#c58a5a]/40">
                <div className="relative h-40 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-[#a96f43]/25 via-[#252728] to-[#151718]">
                  {shop.cover_url ? <img src={shop.cover_url} alt="" className="h-full w-full object-cover opacity-80"/> : null}
                  {shop.logo_url ? <img src={shop.logo_url} alt="" className="absolute bottom-3 left-4 h-14 w-14 rounded-xl border border-white/20 bg-[#1b1d1e] object-cover"/> : <span className="absolute bottom-3 left-4 flex h-14 w-14 items-center justify-center rounded-xl border border-white/15 bg-[#30271f] text-xl font-bold text-[#f0d8c1]">{shop.name.slice(0,1).toUpperCase()}</span>}
                </div>
                <div className="p-5">
                  <h3 className="text-lg font-bold text-white">{shop.name}</h3>
                  <p className="mt-1 min-h-10 text-sm leading-5 text-slate-400">{shop.city && shop.state ? `${shop.city} - ${shop.state}` : shop.address ?? 'Endereço não informado'}</p>
                  {shop.description ? <p className="mt-3 line-clamp-2 text-xs leading-5 text-slate-500">{shop.description}</p> : null}
                  <Link to={`/b/${shop.slug}`} className="mt-5 flex min-h-11 items-center justify-center rounded-xl bg-[#a96f43] px-4 text-sm font-bold text-white transition hover:bg-[#bd8052]">Ver barbearia e agendar <span className="ml-2">→</span></Link>
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </section>

      <section className="border-t border-white/10 bg-[#17191a]">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-5 px-4 py-10 sm:flex-row sm:items-center sm:px-6">
          <div><h2 className="text-xl font-bold text-white">Você tem uma barbearia?</h2><p className="mt-1 text-sm text-slate-400">Conheça as ferramentas para organizar sua operação e receber agendamentos online.</p></div>
          <Link to="/sou-barbeiro" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-[#c58a5a]/40 px-5 text-sm font-bold text-[#e0b58f] transition hover:bg-[#a96f43]/10">Conhecer o BarberFlow</Link>
        </div>
      </section>
      <footer className="border-t border-white/10 px-4 py-6 text-center text-xs text-slate-600">BarberFlow · Agendamento e gestão para barbearias</footer>
    </main>
  );
}
