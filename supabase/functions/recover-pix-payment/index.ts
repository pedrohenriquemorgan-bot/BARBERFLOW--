import { createClient } from "npm:@supabase/supabase-js@2.120.0";

function isSupportedStripeSecretKey(value: string | undefined): value is string {
  return !!value && value.startsWith("sk_test_");
}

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
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
      "Content-Type": "application/json",
    },
  });

Deno.serve(async (req) => {
  const appUrl = Deno.env.get("APP_BASE_URL")?.replace(/\/$/, "");
  if (!appUrl) return new Response("APP_BASE_URL não configurada", { status: 500 });
  let allowedOrigin: string;
  try { allowedOrigin = new URL(appUrl).origin; }
  catch { return new Response("APP_BASE_URL inválida", { status: 500 }); }

  const requestOrigin = req.headers.get("origin") ?? "";
  const corsOrigin = resolveCorsOrigin(requestOrigin, allowedOrigin);
  if (!corsOrigin) return new Response("Origin não permitido", { status: 403 });
  allowedOrigin = corsOrigin;
  if (req.method === "OPTIONS") return new Response("ok", { headers: {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  }});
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
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return json(401, { error: "invalid_session" }, allowedOrigin);
    const userId = authData.user.id;

    const body = await req.json().catch(() => null);
    const sessionId = typeof body?.sessionId === "string" ? body.sessionId : "";
    if (!/^cs_test_[A-Za-z0-9]+$/.test(sessionId)) {
      return json(400, { error: "invalid_checkout_session" }, allowedOrigin);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const stripeGet = async (path: string) => {
      const response = await fetch("https://api.stripe.com/v1/" + path, {
        headers: { Authorization: "Bearer " + stripeKey },
      });
      const data = await response.json();
      if (!response.ok) throw new Error("stripe_retrieve_failed_" + response.status);
      return data;
    };

    const session = await stripeGet("checkout/sessions/" + encodeURIComponent(sessionId));
    const metadata = session.metadata ?? {};
    const paymentId = metadata.subscription_payment_id;
    const barbershopId = metadata.barbershop_id;
    const planId = metadata.plan_id;
    const interval = metadata.billing_interval;

    const uuidOk = (value: unknown) =>
      typeof value === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
    const failedChecks = [
      session.id !== sessionId && "session_id",
      session.object !== "checkout.session" && "session_object",
      session.mode !== "payment" && "mode",
      session.status !== "complete" && "status",
      session.payment_status !== "paid" && "payment_status",
      session.currency !== "brl" && "currency",
      session.livemode !== false && "livemode",
      !Number.isInteger(session.amount_total) && "amount_total",
      typeof session.payment_intent !== "string" && "payment_intent",
      metadata.owner_user_id !== userId && "owner_user_id",
      !uuidOk(paymentId) && "subscription_payment_id",
      !uuidOk(barbershopId) && "barbershop_id",
      !uuidOk(planId) && "plan_id",
      !["monthly", "quarterly", "annual"].includes(interval) && "billing_interval",
    ].filter(Boolean);
    if (failedChecks.length) {
      console.error("[recover-pix-payment] session validation failed", failedChecks);
      return json(409, { error: "stripe_session_validation_failed", failed_checks: failedChecks }, allowedOrigin);
    }

    const { data: payment, error: paymentError } = await admin
      .from("subscription_payments")
      .select("id, subscription_id, barbershop_id, provider, amount, status, plan_id, billing_interval, checkout_session_id")
      .eq("id", paymentId)
      .maybeSingle();
    if (paymentError) throw paymentError;
    if (!payment || payment.provider !== "stripe" || payment.barbershop_id !== barbershopId ||
        payment.plan_id !== planId || payment.billing_interval !== interval ||
        payment.checkout_session_id !== sessionId ||
        Math.round(Number(payment.amount) * 100) !== session.amount_total) {
      return json(409, { error: "database_payment_does_not_match_stripe" }, allowedOrigin);
    }
    if (payment.status === "confirmed") {
      return json(200, { confirmed: true, already_confirmed: true }, allowedOrigin);
    }
    if (payment.status !== "pending") {
      return json(409, { error: "payment_is_not_pending" }, allowedOrigin);
    }

    const { data: membership, error: membershipError } = await admin
      .from("memberships")
      .select("id, barbershop:barbershops(id, status)")
      .eq("barbershop_id", barbershopId)
      .eq("user_id", userId)
      .eq("role", "owner")
      .eq("status", "active")
      .maybeSingle();
    if (membershipError) throw membershipError;
    const barbershop = Array.isArray(membership?.barbershop) ? membership.barbershop[0] : membership?.barbershop;
    if (!membership || !barbershop || barbershop.status !== "active") {
      return json(403, { error: "owner_access_required" }, allowedOrigin);
    }

    const intent = await stripeGet("payment_intents/" + encodeURIComponent(session.payment_intent));
    if (intent.id !== session.payment_intent || intent.object !== "payment_intent" ||
        intent.status !== "succeeded" || intent.currency !== "brl" ||
        intent.amount_received !== session.amount_total ||
        intent.metadata?.subscription_payment_id !== paymentId ||
        intent.metadata?.barbershop_id !== barbershopId ||
        intent.metadata?.plan_id !== planId ||
        intent.metadata?.billing_interval !== interval) {
      return json(409, { error: "stripe_payment_intent_validation_failed" }, allowedOrigin);
    }

    const { data: result, error: confirmError } = await admin.rpc("confirm_pix_subscription_payment", {
      p_payment_id: paymentId,
      p_checkout_session_id: sessionId,
      p_payment_intent_id: intent.id,
      p_amount_cents: intent.amount_received,
    });
    if (confirmError) throw confirmError;
    return json(200, { confirmed: true, result }, allowedOrigin);
  } catch (error) {
    console.error("[recover-pix-payment] failed", error instanceof Error ? error.message : "unknown");
    return json(500, { error: "recovery_failed" }, allowedOrigin);
  }
});