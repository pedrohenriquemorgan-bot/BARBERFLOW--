-- Pix avulso para assinaturas com renovação manual.
-- A migração é aditiva: preserva os pagamentos e assinaturas existentes.

alter table public.subscription_payments
  add column plan_id uuid references public.plans(id) on delete restrict,
  add column billing_interval text,
  add column checkout_session_id text;

alter table public.subscription_payments
  add constraint subscription_payments_billing_interval_check
  check (billing_interval is null or billing_interval in ('monthly', 'quarterly', 'annual'));

create unique index subscription_payments_checkout_session_key
  on public.subscription_payments (checkout_session_id)
  where checkout_session_id is not null;

-- Uma única cobrança Pix pendente por assinatura evita que dois pagamentos
-- concorrentes concedam períodos duplicados.
create unique index subscription_payments_one_pending_pix_per_subscription
  on public.subscription_payments (subscription_id)
  where provider = 'stripe'
    and billing_interval is not null
    and status = 'pending';

create or replace function public.confirm_pix_subscription_payment(
  p_payment_id uuid,
  p_checkout_session_id text,
  p_payment_intent_id text,
  p_amount_cents integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.subscription_payments%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_plan_id uuid;
  v_months integer;
  v_now timestamptz := now();
  v_period_start timestamptz;
  v_period_end timestamptz;
begin
  if p_payment_id is null
     or p_checkout_session_id is null or btrim(p_checkout_session_id) = ''
     or p_payment_intent_id is null or btrim(p_payment_intent_id) = ''
     or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid_pix_confirmation_payload';
  end if;

  select * into v_payment
  from public.subscription_payments
  where id = p_payment_id
  for update;

  if not found then
    raise exception 'pix_payment_not_found';
  end if;

  if v_payment.provider <> 'stripe'
     or v_payment.billing_interval not in ('monthly', 'quarterly', 'annual')
     or v_payment.plan_id is null then
    raise exception 'payment_is_not_a_valid_pix_subscription_payment';
  end if;

  if v_payment.checkout_session_id is not null
     and v_payment.checkout_session_id <> p_checkout_session_id then
    raise exception 'checkout_session_mismatch';
  end if;

  if round(v_payment.amount * 100)::integer <> p_amount_cents then
    raise exception 'pix_payment_amount_mismatch';
  end if;

  if v_payment.status = 'confirmed' then
    if v_payment.provider_payment_id = p_payment_intent_id then
      return jsonb_build_object(
        'confirmed', true,
        'already_confirmed', true,
        'subscription_id', v_payment.subscription_id
      );
    end if;
    raise exception 'payment_already_confirmed_with_different_intent';
  end if;

  if v_payment.status <> 'pending' then
    raise exception 'pix_payment_is_not_pending';
  end if;

  select * into v_subscription
  from public.subscriptions
  where id = v_payment.subscription_id
    and barbershop_id = v_payment.barbershop_id
  for update;

  if not found then
    raise exception 'subscription_not_found_for_pix_payment';
  end if;

  if v_subscription.status not in ('trialing', 'blocked', 'active', 'past_due') then
    raise exception 'subscription_status_not_eligible_for_pix';
  end if;

  -- Nunca substituir uma assinatura recorrente de cartão por um pagamento avulso.
  if v_subscription.provider_subscription_id is not null then
    raise exception 'recurring_provider_subscription_already_linked';
  end if;

  select id into v_plan_id
  from public.plans
  where id = v_payment.plan_id and active = true;

  if v_plan_id is null then
    raise exception 'pix_payment_plan_is_inactive_or_missing';
  end if;

  v_months := case v_payment.billing_interval
    when 'monthly' then 1
    when 'quarterly' then 3
    when 'annual' then 12
    else null
  end;

  if v_months is null then
    raise exception 'invalid_pix_billing_interval';
  end if;

  -- Renovações antecipadas começam no fim do período atual.
  -- Assinaturas em trial, bloqueadas ou vencidas começam no momento da confirmação.
  v_period_start := case
    when v_subscription.status = 'active'
      and v_subscription.current_period_end > v_now
      then v_subscription.current_period_end
    else v_now
  end;
  v_period_end := v_period_start + make_interval(months => v_months);

  update public.subscription_payments
  set status = 'confirmed',
      provider_payment_id = p_payment_intent_id,
      checkout_session_id = coalesce(checkout_session_id, p_checkout_session_id),
      paid_at = v_now
  where id = v_payment.id;

  update public.subscriptions
  set plan_id = v_plan_id,
      status = 'active',
      current_period_start = v_period_start,
      current_period_end = v_period_end,
      contracted_price = v_payment.amount,
      provider = 'stripe',
      provider_subscription_id = null,
      cancelled_at = null
  where id = v_subscription.id;

  return jsonb_build_object(
    'confirmed', true,
    'already_confirmed', false,
    'subscription_id', v_subscription.id,
    'period_start', v_period_start,
    'period_end', v_period_end
  );
end;
$$;

revoke all on function public.confirm_pix_subscription_payment(uuid, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.confirm_pix_subscription_payment(uuid, text, text, integer)
  to service_role;

comment on function public.confirm_pix_subscription_payment(uuid, text, text, integer)
  is 'Confirma atomicamente um pagamento Pix Stripe avulso e ativa/renova a assinatura vinculada.';
