import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const TEST_PRICE_IDS = {
  monthly: "price_1UkqxDL21wnshTNGn6uWAidQ",
  quarterly: "price_1UkqyCL21wnshTNGoLToiV1y",
  annual: "price_1UkqyCL21wnshTNGj3Mim9GL",
} as const;

function isSupportedStripeSecretKey(value: string | undefined): value is string {
  return !!value && value.startsWith("sk_test_");
}

const PRICE_IDS = TEST_PRICE_IDS;

const INTERVAL_MONTHS = { monthly: 1, quarterly: 3, annual: 12 } as const;

const corsHeaders = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

function resolveCorsOrigin(requestOrigin: string, configuredOrigin: string): string | null {
  if (!requestOrigin || requestOrigin === configuredOrigin) return configuredOrigin;
  if (requestOrigin === "https://barberflow-sand.vercel.app") return requestOrigin;
  try {
    const url = new URL(requestOrigin);
    if (url.protocol === "https:" &&
        /^barberflow-[a-z0-9]+-pedrohenriquemorgan-bot\\.vercel\\.app$/.test(url.hostname)) {
      return url.origin;
    }
  } catch {
    // Invalid Origin is rejected below.
  }
  return null;
}
const json = (status: number, body: unknown, origin: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  const appUrl = Deno.env.get("APP_BASE_URL")?.replace(/\/$/, "");
  if (!appUrl) return new Response("APP_BASE_URL não configurada", { status: 500 });

  let allowedOrigin: string;
  try {
    allowedOrigin = new URL(appUrl).origin;
  } catch {
    return new Response("APP_BASE_URL inválida", { status: 500 });
  }

  const requestOrigin = req.headers.get("origin") ?? "";
  const corsOrigin = resolveCorsOrigin(requestOrigin, allowedOrigin);
  if (!corsOrigin) return new Response("Origin não permitido", { status: 403 });
  allowedOrigin = corsOrigin;
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(allowedOrigin) });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, allowedOrigin);

  try {
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!isSupportedStripeSecretKey(stripeKey)) {
      return json(503, { error: "stripe_secret_key_not_configured" }, allowedOrigin);
    }
    if (!supabaseUrl || !anonKey || !serviceKey) {
      return json(503, { error: "server_configuration_incomplete" }, allowedOrigin);
    }

    const token = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return json(401, { error: "authentication_required" }, allowedOrigin);

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    if (userError || !userData.user) return json(401, { error: "invalid_session" }, allowedOrigin);

    const body = await req.json().catch(() => null);
    const barbershopId = typeof body?.barbershopId === "string" ? body.barbershopId : "";
    const interval = body?.interval as keyof typeof PRICE_IDS;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(barbershopId) ||
        !Object.hasOwn(PRICE_IDS, interval)) {
      return json(400, { error: "invalid_request" }, allowedOrigin);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: membership, error: membershipError } = await admin
      .from("memberships")
      .select("id, barbershop:barbershops(id, status)")
      .eq("barbershop_id", barbershopId)
      .eq("user_id", userData.user.id)
      .eq("role", "owner")
      .eq("status", "active")
      .maybeSingle();
    if (membershipError) throw membershipError;
    const barbershop = Array.isArray(membership?.barbershop) ? membership.barbershop[0] : membership?.barbershop;
    if (!membership || !barbershop || barbershop.status !== "active") {
      return json(403, { error: "owner_access_required" }, allowedOrigin);
    }

    const { data: subscription, error: subscriptionError } = await admin
      .from("subscriptions")
      .select("id, status, provider_subscription_id")
      .eq("barbershop_id", barbershopId)
      .neq("status", "cancelled")
      .maybeSingle();
    if (subscriptionError) throw subscriptionError;
    if (!subscription) return json(409, { error: "subscription_not_found" }, allowedOrigin);
    if (!["trialing", "blocked", "active", "past_due"].includes(subscription.status)) {
      return json(409, { error: "subscription_not_eligible_for_pix" }, allowedOrigin);
    }
    if (subscription.provider_subscription_id) {
      return json(409, { error: "card_subscription_already_linked" }, allowedOrigin);
    }

    const { data: plan, error: planError } = await admin
      .from("plans")
      .select("id")
      .eq("name", "BarberFlow")
      .eq("active", true)
      .single();
    if (planError || !plan) throw new Error("Plano BarberFlow ativo não encontrado.");

    // Use the exact amount from the existing Stripe recurring Price, but create a
    // one-time Checkout line item. This avoids duplicating commercial prices in code.
    const priceResponse = await fetch(
      `https://api.stripe.com/v1/prices/${encodeURIComponent(PRICE_IDS[interval])}`,
      { headers: { Authorization: `Bearer ${stripeKey}` } },
    );
    const price = await priceResponse.json();
    if (!priceResponse.ok || !price.active || price.currency !== "brl" ||
        !Number.isInteger(price.unit_amount) || price.unit_amount <= 0 || !price.recurring) {
      console.error("[create-pix-checkout] configured Stripe Price is unavailable or invalid", {
        status: priceResponse.status,
        code: price?.error?.code,
      });
      return json(502, { error: "pix_price_unavailable" }, allowedOrigin);
    }
    const configuredMonths = price.recurring.interval === "year"
      ? 12 * price.recurring.interval_count
      : price.recurring.interval === "month"
        ? price.recurring.interval_count
        : 0;
    if (configuredMonths !== INTERVAL_MONTHS[interval]) {
      return json(502, { error: "pix_price_interval_mismatch" }, allowedOrigin);
    }

    const { data: pending, error: pendingError } = await admin
      .from("subscription_payments")
      .select("id, billing_interval, checkout_session_id")
      .eq("subscription_id", subscription.id)
      .eq("provider", "stripe")
      .eq("status", "pending")
      .not("billing_interval", "is", null)
      .maybeSingle();
    if (pendingError) throw pendingError;

    if (pending) {
      if (pending.checkout_session_id) {
        const existingResponse = await fetch(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(pending.checkout_session_id)}`,
          { headers: { Authorization: `Bearer ${stripeKey}` } },
        );
        const existingSession = await existingResponse.json();
        if (!existingResponse.ok) throw new Error("Não foi possível consultar a cobrança Pix pendente.");

        if (existingSession.status === "open" && typeof existingSession.url === "string") {
          if (pending.billing_interval !== interval) {
            return json(409, { error: "another_pix_payment_is_pending" }, allowedOrigin);
          }
          return json(200, { url: existingSession.url, reused: true }, allowedOrigin);
        }
        if (existingSession.status === "complete" || existingSession.payment_status === "paid") {
          return json(409, { error: "pix_payment_confirmation_pending" }, allowedOrigin);
        }
        if (existingSession.status !== "expired") {
          return json(409, { error: "pix_payment_is_still_processing" }, allowedOrigin);
        }
      }

      const { error: expirePendingError } = await admin
        .from("subscription_payments")
        .update({ status: "refused" })
        .eq("id", pending.id)
        .eq("status", "pending");
      if (expirePendingError) throw expirePendingError;
    }

    const { data: payment, error: paymentError } = await admin
      .from("subscription_payments")
      .insert({
        subscription_id: subscription.id,
        barbershop_id: barbershopId,
        provider: "stripe",
        amount: price.unit_amount / 100,
        status: "pending",
        plan_id: plan.id,
        billing_interval: interval,
      })
      .select("id")
      .single();
    if (paymentError) {
      if (paymentError.code === "23505") {
        return json(409, { error: "another_pix_payment_is_pending" }, allowedOrigin);
      }
      throw paymentError;
    }

    const params = new URLSearchParams();
    params.set("mode", "payment");
    params.set("allowed_payment_method_types[0]", "pix");
    params.set("line_items[0][price_data][currency]", "brl");
    params.set("line_items[0][price_data][unit_amount]", String(price.unit_amount));
    params.set("line_items[0][price_data][product_data][name]", `BarberFlow — plano ${interval}`);
    params.set("line_items[0][quantity]", "1");
    params.set("success_url", `${appUrl}/assinatura?checkout=pix_success&session_id={CHECKOUT_SESSION_ID}`);
    params.set("cancel_url", `${appUrl}/assinatura?checkout=pix_cancelled`);
    params.set("client_reference_id", barbershopId);
    if (userData.user.email) params.set("customer_email", userData.user.email);
    params.set("metadata[barbershop_id]", barbershopId);
    params.set("metadata[owner_user_id]", userData.user.id);
    params.set("metadata[plan_id]", plan.id);
    params.set("metadata[billing_interval]", interval);
    params.set("metadata[subscription_payment_id]", payment.id);
    params.set("payment_intent_data[metadata][subscription_payment_id]", payment.id);
    params.set("payment_intent_data[metadata][barbershop_id]", barbershopId);
    params.set("payment_intent_data[metadata][plan_id]", plan.id);
    params.set("payment_intent_data[metadata][billing_interval]", interval);

    const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": `bf-pix-${payment.id}`,
      },
      body: params,
    });
    const session = await stripeResponse.json();
    if (!stripeResponse.ok || typeof session.url !== "string") {
      await admin.from("subscription_payments")
        .update({ status: "refused" }).eq("id", payment.id).eq("status", "pending");
      console.error("[create-pix-checkout] Stripe rejected Pix Checkout", {
        status: stripeResponse.status,
        type: session?.error?.type,
        code: session?.error?.code,
        param: session?.error?.param,
      });
      return json(502, { error: "stripe_pix_checkout_failed", message: "Não foi possível gerar o Pix agora." }, allowedOrigin);
    }

    const { error: updatePaymentError } = await admin
      .from("subscription_payments")
      .update({
        checkout_session_id: session.id,
        due_at: typeof session.expires_at === "number"
          ? new Date(session.expires_at * 1000).toISOString()
          : null,
      })
      .eq("id", payment.id);
    if (updatePaymentError) {
      // The session metadata still identifies the payment; the webhook can safely
      // complete it even if this non-critical linkage update needs recovery.
      console.error("[create-pix-checkout] could not save Checkout Session reference", {
        code: updatePaymentError.code,
      });
    }

    return json(200, { url: session.url }, allowedOrigin);
  } catch (error) {
    console.error("[create-pix-checkout] failed", error instanceof Error ? error.message : "unknown");
    return json(500, { error: "internal_error" }, allowedOrigin);
  }
});
