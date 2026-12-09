import { withSupabase } from 'npm:@supabase/server@1';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { z } from 'npm:zod@3.23.8';

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
const schema = z.object({
  barbershopId: z.string().uuid(),
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(5000),
});

const handler = withSupabase({ auth: 'user' }, async (req, ctx) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json(400, { error: 'invalid_input' });

  const userId = ctx.userClaims?.id;
  if (!userId) return json(401, { error: 'unauthorized' });

  const { barbershopId, message } = parsed.data;
  // Supabase secret API keys must be sent in apikey only, never as Bearer JWT.
  // supabase-js adds Authorization by default, so strip it for this admin client.
  const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
  const secretKey = secretKeys.default ?? Object.values(secretKeys)[0];
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  if (typeof secretKey !== 'string' || !supabaseUrl) {
    console.error('Flow.IA admin client configuration is missing');
    return json(503, { error: 'supabase_admin_not_configured' });
  }
  const adminFetch: typeof fetch = (input, init) => {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.delete('authorization');
    return fetch(input, { ...init, headers });
  };
  const admin = createClient(supabaseUrl, secretKey, {
    global: { fetch: adminFetch },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const userClient = ctx.supabase;

  const { data: membership, error: membershipError } = await admin
    .from('memberships')
    .select('role,status')
    .eq('barbershop_id', barbershopId)
    .eq('user_id', userId)
    .maybeSingle();

  if (membershipError) {
    console.error('Flow.IA membership lookup failed:', membershipError.message);
    return json(500, { error: 'membership_lookup_failed' });
  }
  if (!membership || membership.role !== 'owner' || membership.status !== 'active') {
    return json(403, { error: 'owner_only' });
  }

  const { data: allowed, error: rateError } = await admin.rpc('hit_rate_limit', {
    p_key: `flow-ai:${userId}:${barbershopId}`,
    p_window_seconds: 60,
    p_max: 12,
  });
  if (rateError || allowed !== true) return json(429, { error: 'rate_limited' });

  const key = Deno.env.get('OPENAI_API_KEY');
  if (!key) return json(503, { error: 'flow_ai_not_configured' });

  let conversationId = parsed.data.conversationId;
  if (conversationId) {
    const { data: existing, error } = await admin
      .from('flow_ai_conversations')
      .select('id')
      .eq('id', conversationId)
      .eq('barbershop_id', barbershopId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) return json(500, { error: 'conversation_lookup_failed' });
    if (!existing) return json(404, { error: 'conversation_not_found' });
  } else {
    const { data: created, error } = await admin
      .from('flow_ai_conversations')
      .insert({ barbershop_id: barbershopId, user_id: userId, title: message.slice(0, 90) })
      .select('id')
      .single();
    if (error || !created) return json(500, { error: 'conversation_create_failed' });
    conversationId = created.id;
  }

  const { error: saveUserError } = await admin.from('flow_ai_messages').insert({
    barbershop_id: barbershopId,
    conversation_id: conversationId,
    user_id: userId,
    role: 'user',
    content: message,
  });
  if (saveUserError) return json(500, { error: 'message_save_failed' });

  const { data: history } = await admin
    .from('flow_ai_messages')
    .select('role,content')
    .eq('conversation_id', conversationId)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(12);

  const { data: shop } = await admin
    .from('barbershops')
    .select('timezone')
    .eq('id', barbershopId)
    .maybeSingle();
  const timezone = shop?.timezone ?? 'America/Sao_Paulo';
  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const dateValues = Object.fromEntries(dateParts.map((part) => [part.type, part.value]));
  const year = Number(dateValues.year);
  const month = Number(dateValues.month);
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const to = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;

  const [dashboard, dre, cashflow] = await Promise.all([
    userClient.rpc('financial_dashboard_summary', { p_barbershop_id: barbershopId }),
    userClient.rpc('financial_dre_summary', {
      p_barbershop_id: barbershopId,
      p_from: from,
      p_to: to,
    }),
    userClient.rpc('financial_cashflow_summary', {
      p_barbershop_id: barbershopId,
      p_from: from,
      p_to: to,
    }),
  ]);

  const financeContext = {
    currentMonth: { from, to },
    dashboard: dashboard.error ? { unavailable: true } : dashboard.data,
    dre: dre.error ? { unavailable: true } : dre.data,
    cashflow: cashflow.error ? { unavailable: true } : cashflow.data,
  };

  const messages = [
    {
      role: 'system',
      content: `Você é Flow.IA, assistente de gestão do BarberFlow. Responda em português brasileiro, com objetividade. Você pode analisar apenas os dados financeiros fornecidos no contexto da barbearia ativa. Nunca invente números; se um dado estiver indisponível, diga isso. Explique diferenças entre faturamento, recebimento, saldo e resultado. Não dê aconselhamento jurídico, fiscal ou contábil definitivo. IMPORTANTE: você está em modo somente leitura. Não afirme que criou, alterou, pagou, cancelou ou executou qualquer operação. Se pedirem uma ação, explique que ela ainda precisa ser feita na tela correspondente e confirmada pelo usuário. Não peça nem revele segredos, tokens ou dados de outras barbearias. Contexto financeiro autorizado: ${JSON.stringify(financeContext)}`,
    },
    ...(history ?? []).reverse().map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    })),
  ];

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      messages,
      temperature: 0.2,
      max_tokens: 700,
    }),
  });
  if (!response.ok) {
    console.error('Flow.IA provider error', response.status);
    return json(502, { error: 'ai_provider_error' });
  }

  const payload = await response.json();
  const answer = String(payload.choices?.[0]?.message?.content ?? '').trim();
  if (!answer) return json(502, { error: 'empty_ai_response' });

  const { error: saveAssistantError } = await admin.from('flow_ai_messages').insert({
    barbershop_id: barbershopId,
    conversation_id: conversationId,
    user_id: userId,
    role: 'assistant',
    content: answer,
  });
  if (saveAssistantError) return json(500, { error: 'response_save_failed' });

  await admin
    .from('flow_ai_conversations')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', conversationId)
    .eq('user_id', userId);

  return json(200, { conversationId, answer });
});

export default {
  fetch: (req: Request) => {
    if (req.method === 'OPTIONS') return Promise.resolve(new Response('ok', { headers: cors }));
    return handler(req);
  },
};
