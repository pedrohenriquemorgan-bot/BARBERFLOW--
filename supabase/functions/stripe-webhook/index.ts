import { createClient } from "npm:@supabase/supabase-js@2.120.0";

function isSupportedStripeSecretKey(value: string | undefined): value is string {
  return !!value && (value.startsWith("sk_test_") || value.startsWith("sk_live_"));
}

const PRICE_INTERVALS: Record<string, "monthly" | "quarterly" | "annual"> = {
  // Test-mode prices.
  "price_1UkqxDL21wnshTNGn6uWAidQ": "monthly",
  "price_1UkqyCL21wnshTNGoLToiV1y": "quarterly",
  "price_1UkqyCL21wnshTNGj3Mim9GL": "annual",
  // Canonical live-mode BarberFlow product prices.
  "price_1UkqYILFFjZluvnYnM2Izbex": "monthly",
  "price_1UkqbmLFFjZluvnYZ7ApqF3Y": "quarterly",
  "price_1Ukqc3LFFjZluvnYtOpufLZC": "annual",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifyStripeSignature(rawBody: string, signature: string, secret: string): Promise<boolean> {
  const parts = signature.split(",").map((part) => part.trim().split("="));
  const timestamp = parts.find(([key]) => key === "t")?.[1];
  const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
  if (!timestamp || signatures.length === 0 || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${rawBody}`));
  const expected = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return signatures.some((candidate) => constantTimeEqual(candidate, expected));
}

function minimalPayload(type: string, obj: Record<string, any>) {
  if (type.startsWith("customer.subscription.")) {
    return {
      id: obj.id, status: obj.status, customer: obj.customer, metadata: obj.metadata,
      canceled_at: obj.canceled_at, cancel_at_period_end: obj.cancel_at_period_end,
      current_period_start: obj.current_period_start, current_period_end: obj.current_period_end,
      items: obj.items?.data?.slice(0, 1).map((item: any) => ({
        price: { id: item.price?.id, unit_amount: item.price?.unit_amount },
        current_period_start: item.current_period_start, current_period_end: item.current_period_end,
      })),
    };
  }
  if (type.startsWith("checkout.session.")) {
    return {
      id: obj.id, mode: obj.mode, subscription: obj.subscription, payment_intent: obj.payment_intent,
      customer: obj.customer, client_reference_id: obj.client_reference_id, metadata: obj.metadata,
      payment_status: obj.payment_status, amount_total: obj.amount_total, currency: obj.currency,
      expires_at: obj.expires_at,
    };
  }
  if (type.startsWith("invoice.")) {
    return {
      id: obj.id, subscription: obj.subscription ?? obj.parent?.subscription_details?.subscription,
      amount_paid: obj.amount_paid, amount_due: obj.amount_due, currency: obj.currency,
      status: obj.status, due_date: obj.due_date, status_transitions: obj.status_transitions,
    };
  }
  return { id: obj.id, object: obj.object };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!isSupportedStripeSecretKey(stripeKey) || !webhookSecret?.startsWith("whsec_") || !supabaseUrl || !serviceKey) {
    return json(503, { error: "webhook_not_configured" });
  }

  const rawBody = await req.text();
  const signature = req.headers.get("stripe-signature") ?? "";
  if (!await verifyStripeSignature(rawBody, signature, webhookSecret)) {
    return json(400, { error: "invalid_signature" });
  }

  let event: any;
  try { event = JSON.parse(rawBody); } catch { return json(400, { error: "invalid_json" }); }
  if (!event?.id || !event?.type || !event?.data?.object) return json(400, { error: "invalid_event" });
  if (typeof event.livemode !== "boolean" || event.livemode !== stripeKey.startsWith("sk_live_")) {
    return json(400, { error: "stripe_mode_mismatch" });
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const payload = minimalPayload(event.type, event.data.object);
  const { data: insertedEvent, error: insertError } = await admin.from("webhook_events").insert({
    provider: "stripe",
    external_event_id: event.id,
    event_type: event.type,
    occurred_at: typeof event.created === "number" ? new Date(event.created * 1000).toISOString() : null,
    payload,
    status: "received",
    processing_attempts: 0,
  }).select("id, status").maybeSingle();

  let eventRow = insertedEvent;
  if (insertError?.code === "23505") {
    const { data: priorEvent, error: priorError } = await admin.from("webhook_events")
      .select("id, status").eq("provider", "stripe").eq("external_event_id", event.id).single();
    if (priorError || !priorEvent) return json(500, { error: "event_lookup_failed" });
    if (priorEvent.status === "processed" || priorEvent.status === "ignored") {
      return json(200, { received: true, duplicate: true });
    }
    eventRow = priorEvent;
  } else if (insertError || !eventRow) {
    console.error("Could not persist Stripe event", insertError?.code);
    return json(500, { error: "event_persistence_failed" });
  }

  const stripeGet = async (path: string) => {
    const response = await fetch(`https://api.stripe.com/v1/${path}`, {
      headers: { Authorization: `Bearer ${stripeKey}` },
    });
    const data = await response.json();
    if (!response.ok) throw new Error(`Stripe retrieve failed: ${response.status}`);
    return data;
  };

  const processPixCheckoutSession = async (session: any) => {
    const paymentId = session.metadata?.subscription_payment_id;
    if (session.mode !== "payment" || typeof paymentId !== "string") return null;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(paymentId)) {
      throw new Error("Pix Checkout metadata contains an invalid payment id.");
    }
    if (session.payment_status !== "paid") return null;
    if (session.currency !== "brl" || !Number.isInteger(session.amount_total) ||
        typeof session.payment_intent !== "string") {
      throw new Error("Paid Pix Checkout Session is missing valid payment details.");
    }

    const intent = await stripeGet(`payment_intents/${encodeURIComponent(session.payment_intent)}`);
    if (intent.status !== "succeeded" || intent.currency !== "brl" ||
        intent.amount_received !== session.amount_total ||
        intent.metadata?.subscription_payment_id !== paymentId) {
      throw new Error("Stripe PaymentIntent does not match the paid Pix Checkout Session.");
    }

    const { data, error } = await admin.rpc("confirm_pix_subscription_payment", {
      p_payment_id: paymentId,
      p_checkout_session_id: session.id,
      p_payment_intent_id: intent.id,
      p_amount_cents: intent.amount_received,
    });
    if (error) throw error;
    return { subscriptionId: data?.subscription_id ?? null };
  };

  const failPixCheckoutSession = async (session: any) => {
    const paymentId = session.metadata?.subscription_payment_id;
    if (session.mode !== "payment" || typeof paymentId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(paymentId)) {
      return;
    }
    const { data: payment, error: lookupError } = await admin.from("subscription_payments")
      .select("id, status, checkout_session_id")
      .eq("id", paymentId).eq("provider", "stripe").not("billing_interval", "is", null).maybeSingle();
    if (lookupError) throw lookupError;
    if (!payment || payment.status !== "pending") return;
    if (payment.checkout_session_id && payment.checkout_session_id !== session.id) {
      throw new Error("Expired Pix Checkout Session does not match the pending payment.");
    }
    const { error } = await admin.from("subscription_payments")
      .update({ status: "refused" }).eq("id", paymentId).eq("status", "pending");
    if (error) throw error;
  };

  const syncSubscription = async (subscription: any) => {
    const metadata = subscription.metadata ?? {};
    const barbershopId = metadata.barbershop_id;
    const planId = metadata.plan_id;
    const item = subscription.items?.data?.[0];
    const priceId = item?.price?.id;
    if (!barbershopId || !planId || !PRICE_INTERVALS[priceId]) {
      throw new Error("Subscription metadata or allowlisted price is missing.");
    }

    const periodStart = subscription.current_period_start ?? item?.current_period_start;
    const periodEnd = subscription.current_period_end ?? item?.current_period_end;
    const periodStartIso = typeof periodStart === "number" ? new Date(periodStart * 1000).toISOString() : null;
    const periodEndIso = typeof periodEnd === "number" ? new Date(periodEnd * 1000).toISOString() : null;
    const contractedPrice = typeof item.price.unit_amount === "number" ? item.price.unit_amount / 100 : null;
    const stripeStatus = subscription.status;
    if (stripeStatus === "active" && (!periodStartIso || !periodEndIso || !contractedPrice || !Number.isFinite(contractedPrice))) {
      throw new Error("Active Stripe subscription is missing valid billing period or price.");
    }
    const { data: validPlan, error: planCheckError } = await admin.from("plans")
      .select("id").eq("id", planId).eq("active", true).maybeSingle();
    if (planCheckError) throw planCheckError;
    if (!validPlan) throw new Error("Stripe subscription references an inactive or unknown BarberFlow plan.");

    const { data: current, error: currentError } = await admin.from("subscriptions")
      .select("id, status, provider_subscription_id")
      .eq("barbershop_id", barbershopId).neq("status", "cancelled").maybeSingle();
    if (currentError) throw currentError;

    if (stripeStatus === "active") {
      if (current && current.provider_subscription_id && current.provider_subscription_id !== subscription.id) {
        throw new Error("A different Stripe subscription is already linked to this barbershop.");
      }
      const values = {
        plan_id: planId, status: "active", current_period_start: periodStartIso,
        current_period_end: periodEndIso, contracted_price: contractedPrice,
        provider: "stripe", provider_subscription_id: subscription.id,
      };
      if (current) {
        const { error } = await admin.from("subscriptions").update(values).eq("id", current.id);
        if (error) throw error;
      } else {
        const { error } = await admin.from("subscriptions").insert({ barbershop_id: barbershopId, ...values });
        if (error) throw error;
      }
      return { barbershopId, subscriptionId: subscription.id };
    }

    if (stripeStatus === "past_due" && current &&
        current.provider_subscription_id === subscription.id) {
      const { error } = await admin.from("subscriptions").update({ status: "past_due" }).eq("id", current.id);
      if (error) throw error;
    }

    // Stripe can move a delinquent subscription from past_due to unpaid after retries.
    // Keep access fail-closed even if the earlier invoice.payment_failed event was missed.
    if (["unpaid", "paused", "incomplete_expired"].includes(stripeStatus) &&
        current && current.provider_subscription_id === subscription.id) {
      const { error } = await admin.from("subscriptions").update({ status: "blocked" }).eq("id", current.id);
      if (error) throw error;
    }

    if (stripeStatus === "canceled" && current && current.provider_subscription_id === subscription.id) {
      const { error } = await admin.from("subscriptions").update({
        status: "cancelled", cancelled_at: new Date().toISOString(),
      }).eq("id", current.id);
      if (error) throw error;
    }
    return { barbershopId, subscriptionId: subscription.id };
  };

  try {
    const object = event.data.object;
    let synced: { barbershopId: string; subscriptionId: string } | null = null;

    if (event.type === "checkout.session.completed" && typeof object.subscription === "string") {
      const subscription = await stripeGet(`subscriptions/${object.subscription}`);
      synced = await syncSubscription(subscription);
    } else if (
      event.type === "checkout.session.completed" ||
      event.type === "checkout.session.async_payment_succeeded"
    ) {
      const pixResult = await processPixCheckoutSession(object);
      if (pixResult?.subscriptionId) {
        synced = { barbershopId: object.metadata?.barbershop_id ?? "", subscriptionId: pixResult.subscriptionId };
      }
    } else if (
      event.type === "checkout.session.async_payment_failed" ||
      event.type === "checkout.session.expired"
    ) {
      await failPixCheckoutSession(object);
    } else if (event.type.startsWith("customer.subscription.")) {
      synced = await syncSubscription(object);
    } else if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
      const subscriptionId = object.subscription ?? object.parent?.subscription_details?.subscription;
      if (typeof subscriptionId === "string") {
        const subscription = await stripeGet(`subscriptions/${subscriptionId}`);
        synced = await syncSubscription(subscription);
        const { data: dbSubscription, error: lookupError } = await admin.from("subscriptions")
          .select("id, barbershop_id").eq("provider", "stripe")
          .eq("provider_subscription_id", subscriptionId).maybeSingle();
        if (lookupError) throw lookupError;

        const amountCents = event.type === "invoice.paid" ? object.amount_paid : object.amount_due;
        if (dbSubscription && typeof amountCents === "number" && amountCents > 0) {
          const payment = {
            subscription_id: dbSubscription.id,
            barbershop_id: dbSubscription.barbershop_id,
            provider: "stripe",
            provider_payment_id: object.id,
            amount: amountCents / 100,
            status: event.type === "invoice.paid" ? "confirmed" : "refused",
            paid_at: event.type === "invoice.paid"
              ? (typeof object.status_transitions?.paid_at === "number"
                ? new Date(object.status_transitions.paid_at * 1000).toISOString() : new Date().toISOString())
              : null,
            due_at: typeof object.due_date === "number" ? new Date(object.due_date * 1000).toISOString() : null,
          };
          const { data: existingPayment, error: paymentLookupError } = await admin.from("subscription_payments")
            .select("id").eq("provider", "stripe").eq("provider_payment_id", object.id).maybeSingle();
          if (paymentLookupError) throw paymentLookupError;
          const paymentResult = existingPayment
            ? await admin.from("subscription_payments").update(payment).eq("id", existingPayment.id)
            : await admin.from("subscription_payments").insert(payment);
          if (paymentResult.error) throw paymentResult.error;
        }
      }
    }

    const { error: doneError } = await admin.from("webhook_events").update({
      status: "processed", processing_attempts: 1, processed_at: new Date().toISOString(), last_error: null,
    }).eq("id", eventRow.id);
    if (doneError) throw doneError;
    return json(200, { received: true, processed: true, subscription: synced?.subscriptionId ?? null });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "unknown_error";
    await admin.from("webhook_events").update({
      status: "failed", processing_attempts: 1, last_error: message,
    }).eq("id", eventRow.id);
    console.error("Stripe webhook processing failed", event.type, message);
    return json(500, { error: "webhook_processing_failed" });
  }
});
