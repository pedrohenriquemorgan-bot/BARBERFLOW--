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
        /^barberflow-[a-z0-9]+-pedrohenriquemorgan-bot\.vercel\.app$/.test(url.hostname)) {
      return url.origin;
    }
  } catch {
    // Invalid Origin is rejected below.
  }
  return null;
}
const json = (status: number, body: unknown, origin: string) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), "Content-Type": "application/json" } });

// Extract only diagnostic fields. Never log request headers, tokens, environment values,
// Stripe keys, full provider payloads, or customer/payment data.
function getSafeErrorDetails(error: unknown) {
  if (error instanceof Error) {
    return { name: error.name, message: error.message };
  }
  if (error && typeof error === "object") {
    const value = error as Record<string, unknown>;
    return {
      name: typeof value.name === "string" ? value.name : undefined,
      message: typeof value.message === "string" ? value.message : undefined,
      code: typeof value.code === "string" ? value.code : undefined,
      details: typeof value.details === "string" ? value.details : undefined,
      hint: typeof value.hint === "string" ? value.hint : undefined,
    };
  }
  return { message: String(error) };
}

Deno.serve(async (req) => {
  const appUrl = Deno.env.get("APP_BASE_URL")?.replace(/\/$/, "");
  const requestOrigin = req.headers.get("origin") ?? "";
  if (!appUrl) return new Response("APP_BASE_URL não configurada", { status: 500 });

  let allowedOrigin: string;
  try {
    allowedOrigin = new URL(appUrl).origin;
  } catch (error) {
    console.error("[create-checkout-session] invalid APP_BASE_URL", JSON.stringify(getSafeErrorDetails(error)));
    return new Response("APP_BASE_URL inválida", { status: 500 });
  }

  const corsOrigin = resolveCorsOrigin(requestOrigin, allowedOrigin);
  if (!corsOrigin) return new Response("Origin não permitido", { status: 403 });
  allowedOrigin = corsOrigin;
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(allowedOrigin) });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, allowedOrigin);

  let stage = "configuration";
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

    stage = "authentication";
    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return json(401, { error: "authentication_required" }, allowedOrigin);

    const userClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    if (userError || !userData.user) return json(401, { error: "invalid_session" }, allowedOrigin);

    stage = "request_validation";
    const body = await req.json().catch(() => null);
    const barbershopId = typeof body?.barbershopId === "string" ? body.barbershopId : "";
    const interval = body?.interval as keyof typeof PRICE_IDS;
    const suppliedRequestId = typeof body?.requestId === "string" ? body.requestId : "";
    const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(suppliedRequestId)
      ? suppliedRequestId
      : crypto.randomUUID();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(barbershopId) ||
        !Object.hasOwn(PRICE_IDS, interval)) {
      return json(400, { error: "invalid_request" }, allowedOrigin);
    }

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    stage = "membership_lookup";
    const { data: membership, error: membershipError } = await admin
      .from("memberships")
      .select("id, role, status, barbershop:barbershops(id, name, status)")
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

    stage = "subscription_lookup";
    const { data: existing, error: subscriptionError } = await admin
      .from("subscriptions")
      .select("id, status, provider_subscription_id")
      .eq("barbershop_id", barbershopId)
      .neq("status", "cancelled")
      .maybeSingle();
    if (subscriptionError) throw subscriptionError;
    if (existing && (
      !["trialing", "blocked"].includes(existing.status) ||
      (existing.status === "blocked" && Boolean(existing.provider_subscription_id))
    )) {
      return json(409, { error: "subscription_already_exists", status: existing.status }, allowedOrigin);
    }

    stage = "plan_lookup";
    const { data: plan, error: planError } = await admin
      .from("plans").select("id").eq("name", "BarberFlow").eq("active", true).single();
    if (planError) throw planError;
    if (!plan) throw new Error("Plano BarberFlow ativo não encontrado.");

    stage = "stripe_checkout";
    const params = new URLSearchParams();
    params.set("mode", "subscription");
    params.set("line_items[0][price]", PRICE_IDS[interval]);
    params.set("line_items[0][quantity]", "1");
    params.set("success_url", `${appUrl}/assinatura?checkout=success&session_id={CHECKOUT_SESSION_ID}`);
    params.set("cancel_url", `${appUrl}/assinatura?checkout=cancelled`);
    params.set("client_reference_id", barbershopId);
    if (userData.user.email) params.set("customer_email", userData.user.email);
    params.set("metadata[barbershop_id]", barbershopId);
    params.set("metadata[owner_user_id]", userData.user.id);
    params.set("metadata[plan_id]", plan.id);
    params.set("metadata[billing_interval]", interval);
    params.set("subscription_data[metadata][barbershop_id]", barbershopId);
    params.set("subscription_data[metadata][owner_user_id]", userData.user.id);
    params.set("subscription_data[metadata][plan_id]", plan.id);
    params.set("subscription_data[metadata][billing_interval]", interval);

    const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Idempotency-Key": `bf-checkout-${barbershopId}-${interval}-${requestId}`,
      },
      body: params,
    });
    const session = await stripeResponse.json();
    if (!stripeResponse.ok) {
      if (session?.error?.type === "idempotency_error" || session?.error?.code === "idempotency_key_in_use") {
        return json(409, { error: "checkout_already_in_progress" }, allowedOrigin);
      }
      console.error("[create-checkout-session] Stripe rejected checkout", JSON.stringify({
        stage,
        httpStatus: stripeResponse.status,
        type: session?.error?.type,
        code: session?.error?.code,
        message: session?.error?.message,
        param: session?.error?.param,
      }));
      return json(502, { error: "stripe_checkout_failed", message: "Não foi possível iniciar o checkout." }, allowedOrigin);
    }
    if (typeof session.url !== "string") throw new Error("Stripe não retornou a URL do Checkout.");
    return json(200, { url: session.url }, allowedOrigin);
  } catch (error) {
    console.error("[create-checkout-session] failed", JSON.stringify({
      stage,
      ...getSafeErrorDetails(error),
    }));
    return json(500, { error: "internal_error", stage }, allowedOrigin);
  }
});
