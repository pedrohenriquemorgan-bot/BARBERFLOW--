import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { useBarbershops } from "@/features/barbershops/BarbershopContext";
import { supabase } from "@/shared/lib/supabase";

const options = [
  { id: "monthly", title: "Mensal", amount: "R$ 39,99", detail: "Cobrado mensalmente", equivalent: "R$ 39,99/mês", note: "Flexibilidade mensal" },
  { id: "quarterly", title: "Trimestral", amount: "R$ 107,97", detail: "Cobrado a cada 3 meses", equivalent: "R$ 35,99/mês", note: "Economize R$ 12,00", featured: true },
  { id: "annual", title: "Anual", amount: "R$ 379,88", detail: "Cobrado uma vez por ano", equivalent: "R$ 31,66/mês", note: "Economize R$ 100,00" },
] as const;

export function SubscriptionPage() {
  const { active, loading: membershipsLoading } = useBarbershops();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const checkoutState = searchParams.get("checkout");
  const sessionId = searchParams.get("session_id");
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pixRecovery, setPixRecovery] = useState<"idle" | "checking" | "confirmed" | "pending">("idle");

  const isOwner = active?.membership.role === "owner";

  useEffect(() => {
    if (checkoutState !== "pix_success" || !sessionId || !active || !isOwner) return;
    let cancelled = false;
    setPixRecovery("checking");
    void supabase.functions.invoke("recover-pix-payment", { body: { sessionId } })
      .then(({ data, error: invokeError }) => {
        if (cancelled) return;
        if (!invokeError && data?.confirmed === true) {
          setPixRecovery("confirmed");
          void queryClient.invalidateQueries({ queryKey: ["subscription-access", active.barbershop.id] });
        } else {
          setPixRecovery("pending");
        }
      })
      .catch(() => {
        if (!cancelled) setPixRecovery("pending");
      });
    return () => { cancelled = true; };
  }, [checkoutState, sessionId, active?.barbershop.id, isOwner, queryClient]);

  async function startCheckout(interval: (typeof options)[number]["id"]) {
    if (!active || !isOwner || loading) return;
    setError("");
    setLoading(interval);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("create-checkout-session", {
        body: { barbershopId: active.barbershop.id, interval, requestId: crypto.randomUUID() },
      });
      if (invokeError || typeof data?.url !== "string") {
        let code = typeof data?.error === "string" ? data.error : "";
        const context = (invokeError as { context?: unknown } | null)?.context;
        if (!code && context instanceof Response) {
          const body = await context.clone().json().catch(() => null) as { error?: string } | null;
          code = typeof body?.error === "string" ? body.error : "";
        }
        const messages: Record<string, string> = {
          checkout_already_in_progress: "Esta tentativa já foi iniciada. Aguarde alguns instantes e tente novamente.",
          subscription_already_exists: "Esta barbearia já possui uma assinatura ou pagamento de cartão vinculado.",
          owner_access_required: "Somente o proprietário da barbearia pode iniciar a assinatura.",
          stripe_secret_key_not_configured: "O ambiente Stripe de testes não está configurado no servidor.",
          server_configuration_incomplete: "A configuração do serviço de pagamentos está incompleta.",
          stripe_checkout_failed: "O Stripe recusou a criação do checkout. Confira os preços e o produto no ambiente de testes.",
          internal_error: "O servidor encontrou um erro na etapa " + (typeof data?.stage === "string" ? data.stage : "de processamento") + ".",
        };
        setError(messages[code] ?? "Não foi possível abrir o checkout. Código: " + (code || "resposta_inválida") + ".");
        return;
      }
      window.location.assign(data.url);
    } catch {
      setError("Não foi possível comunicar com o serviço de pagamentos. Nenhuma assinatura foi ativada. Tente novamente.");
    } finally {
      setLoading(null);
    }
  }

  async function startPixCheckout(interval: (typeof options)[number]["id"]) {
    if (!active || !isOwner || loading) return;
    setError("");
    setLoading(`pix-${interval}`);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("create-pix-checkout", {
        body: { barbershopId: active.barbershop.id, interval },
      });
      if (invokeError || typeof data?.url !== "string") {
        let code = typeof data?.error === "string" ? data.error : "";
        const context = (invokeError as { context?: unknown } | null)?.context;
        if (!code && context instanceof Response) {
          const body = await context.clone().json().catch(() => null) as { error?: string } | null;
          code = typeof body?.error === "string" ? body.error : "";
        }
        const messages: Record<string, string> = {
          another_pix_payment_is_pending: "Já existe um pagamento Pix em andamento. Aguarde a confirmação antes de gerar outro.",
          pix_payment_confirmation_pending: "O Stripe já recebeu a conclusão do checkout. Estamos aguardando a confirmação do Pix; não gere outra cobrança.",
          subscription_not_found: "A assinatura inicial desta barbearia não foi encontrada. Nenhuma cobrança foi criada. Atualize a página; se o erro continuar, fale com o suporte.",
          subscription_not_eligible_for_pix: "Esta assinatura não está disponível para pagamento Pix. Atualize a página ou procure o suporte.",
          owner_access_required: "Somente o proprietário da barbearia pode iniciar este pagamento.",
          card_subscription_already_linked: "Esta barbearia já possui uma assinatura vinculada ao cartão. Gerencie a renovação na área de assinatura.",
          pix_price_unavailable: "O preço Pix está temporariamente indisponível no Stripe. Nenhuma assinatura foi ativada.",
          pix_price_interval_mismatch: "A configuração do ciclo de cobrança está inconsistente. Nenhuma cobrança foi criada; procure o suporte.",
          stripe_pix_checkout_failed: "O Stripe não conseguiu gerar a sessão Pix. Nenhuma assinatura foi ativada. Tente novamente mais tarde.",
          stripe_test_key_not_configured: "O ambiente de pagamentos de teste não está configurado corretamente.",
          server_configuration_incomplete: "A configuração do servidor de pagamentos está incompleta. Procure o suporte.",
        };
        setError(messages[code] ?? "Não foi possível gerar o Pix. Nenhuma assinatura será ativada sem confirmação do Stripe. Tente novamente mais tarde ou procure o suporte.");
        return;
      }
      window.location.assign(data.url);
    } catch {
      setError("Não foi possível comunicar com o serviço de pagamentos. Nenhuma assinatura foi ativada. Tente novamente mais tarde.");
    } finally {
      setLoading(null);
    }
  }

  if (membershipsLoading) {
    return <main className="flex min-h-screen items-center justify-center bg-[#111111] p-6 text-slate-300">Carregando barbearia…</main>;
  }

  if (!active) {
    return <main className="flex min-h-screen items-center justify-center bg-[#111111] p-6 text-slate-300">Nenhuma barbearia ativa foi encontrada nesta conta.</main>;
  }

  if (!isOwner) {
    return <main className="flex min-h-screen items-center justify-center bg-[#111111] p-6 text-slate-300">Somente o proprietário pode gerenciar a assinatura.</main>;
  }

  return (
    <main className="min-h-screen bg-[#111111] px-4 py-10 text-[#E5E5E5] sm:px-6">
      <div className="mx-auto max-w-5xl">
        <Link to="/app" className="text-sm text-slate-400 transition hover:text-white">← Voltar ao BarberFlow</Link>
        <header className="mt-8 max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#93C5FD]">Assinatura BarberFlow</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">Escolha como deseja pagar.</h1>
          <p className="mt-3 text-sm leading-6 text-slate-400">Um único plano, com todos os recursos. Escolha apenas a frequência de cobrança.</p>
        </header>

        {checkoutState === "success" && (
          <div className="mt-7 rounded-2xl border border-blue-400/30 bg-blue-400/10 p-4 text-sm leading-6 text-blue-100">
            Checkout concluído. Estamos aguardando a confirmação segura do Stripe para liberar a assinatura. Se o acesso não atualizar, aguarde alguns instantes e atualize esta página.
          </div>
        )}
        {checkoutState === "pix_success" && (
          <div className="mt-7 rounded-2xl border border-blue-400/30 bg-blue-400/10 p-4 text-sm leading-6 text-blue-100">
            {pixRecovery === "checking"
              ? "Verificando a confirmação do Pix diretamente no Stripe…"
              : pixRecovery === "confirmed"
                ? "Pix confirmado. A assinatura foi atualizada com segurança."
                : "Checkout Pix concluído. O pagamento ainda está aguardando confirmação. O webhook do Stripe atualizará a assinatura assim que o pagamento for confirmado."}
          </div>
        )}
        {checkoutState === "pix_cancelled" && (
          <div className="mt-7 rounded-2xl border border-white/10 bg-[#242424] p-4 text-sm text-slate-300">
            O pagamento Pix foi cancelado. Nenhuma assinatura foi ativada.
          </div>
        )}
        {checkoutState === "cancelled" && (
          <div className="mt-7 rounded-2xl border border-white/10 bg-[#242424] p-4 text-sm text-slate-300">
            O checkout foi cancelado. Nenhuma nova assinatura foi ativada.
          </div>
        )}

        <section className="mt-8 grid gap-4 md:grid-cols-3">
          {options.map((option) => (
            <article key={option.id} className={`relative flex flex-col rounded-3xl border p-6 ${"featured" in option && option.featured ? "border-[#3B82F6]/60 bg-[#202A3A] shadow-xl shadow-black/20" : "border-white/10 bg-[#202020]"}`}>
              {"featured" in option && option.featured && <span className="absolute right-5 top-5 rounded-full bg-[#2563EB]/20 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#BFDBFE]">Mais escolhido</span>}
              <h2 className="text-lg font-semibold text-white">{option.title}</h2>
              <p className="mt-5 text-3xl font-bold tracking-tight text-white">{option.amount}</p>
              <p className="mt-1 text-sm text-slate-400">{option.detail}</p>
              <div className="mt-5 rounded-xl bg-black/20 p-3">
                <p className="text-sm font-semibold text-slate-200">{option.equivalent}</p>
                <p className="mt-1 text-xs text-slate-400">{option.note}</p>
              </div>
              <button
                type="button"
                onClick={() => void startCheckout(option.id)}
                disabled={loading !== null}
                className="mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#2563EB] px-4 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading === option.id ? "Abrindo checkout…" : "Assinar plano"}
              </button>
              <button
                type="button"
                onClick={() => void startPixCheckout(option.id)}
                disabled={loading !== null}
                className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-[#2DD4BF]/40 bg-[#0F2927] px-4 text-sm font-semibold text-[#99F6E4] transition hover:bg-[#123A36] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading === `pix-${option.id}` ? "Gerando Pix…" : "Pagar com Pix"}
              </button>
            </article>
          ))}
        </section>

        {error && <p role="alert" className="mt-5 rounded-xl border border-red-400/20 bg-red-400/10 p-4 text-sm text-red-200">{error}</p>}

        <div className="mt-8 rounded-2xl border border-white/10 bg-[#1A1A1A] p-5">
          <p className="text-sm font-semibold text-white">Pagamento seguro</p>
          <p className="mt-2 text-sm leading-6 text-slate-400">O pagamento é processado na página segura do Stripe. No cartão, a cobrança é recorrente. No Pix, o pagamento é avulso e a renovação é manual. A assinatura só é ativada depois que o BarberFlow recebe e valida a confirmação do pagamento.</p>
        </div>
      </div>
    </main>
  );
}
