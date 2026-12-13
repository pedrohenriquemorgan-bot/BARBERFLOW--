// Edge Function: único ponto de entrada da reserva pública (cliente sem conta).
// Usa service_role SOMENTE aqui, no servidor. Aplica: validação (Zod), rate limit no banco e captcha (Cloudflare Turnstile).
// Captcha: se TURNSTILE_SECRET_KEY não estiver definido, a criação de reserva é RECUSADA, salvo ALLOW_NO_CAPTCHA=true (apenas desenvolvimento).
// Telefone sem "+" é interpretado como brasileiro (+55). Limites de taxa abaixo são provisórios.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import { z } from 'npm:zod@3.23.8';

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});
const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? '*';
const cors = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, '');
  const e164 = digits.startsWith('+') ? digits : /^\d{10,11}$/.test(digits) ? `+55${digits}` : digits;
  return /^\+[1-9]\d{7,14}$/.test(e164) ? e164 : null;
}

const uuid = z.string().uuid();
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('discover'), query: z.string().trim().max(120).default('') }),
  z.object({ action: z.literal('barbershop'), slug: z.string().min(3).max(60) }),
  z.object({ action: z.literal('slots'), barbershopId: uuid, professionalId: uuid, serviceIds: z.array(uuid).min(1).max(10).refine((ids) => new Set(ids).size === ids.length), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  z.object({
    action: z.literal('create'), barbershopId: uuid, professionalId: uuid, serviceIds: z.array(uuid).min(1).max(10).refine((ids) => new Set(ids).size === ids.length), startsAt: z.string().datetime({ offset: true }),
    name: z.string().trim().min(2).max(120), phone: z.string().min(8).max(25), whatsappConsent: z.boolean().default(false),
    captchaToken: z.string().max(4000).optional(),
  }),
  z.object({ action: z.literal('get'), token: z.string().min(20).max(200) }),
  z.object({ action: z.literal('cancel'), token: z.string().min(20).max(200) }),
  z.object({ action: z.literal('reschedule'), token: z.string().min(20).max(200), startsAt: z.string().datetime({ offset: true }) }),
]);

const ERROR_STATUS: Record<string, [number, string]> = {
  slot_unavailable: [409, 'Este horário não está mais disponível.'],
  invalid_services: [400, 'Selecione serviços válidos para este profissional.'],
  too_many_pending: [429, 'Você já tem solicitações pendentes. Aguarde a resposta da barbearia.'],
  invalid_token: [404, 'Link inválido ou expirado.'],
  invalid_state: [409, 'Esta reserva não permite essa ação no momento.'],
  cancel_window_closed: [409, 'O prazo de cancelamento terminou. Entre em contato com a barbearia.'],
  reschedule_already_pending: [409, 'Já existe um pedido de reagendamento aguardando resposta.'],
  subscription_not_operational: [404, 'Barbearia indisponível para agendamentos.'],
};

async function verifyCaptcha(token: string | undefined, ip: string): Promise<boolean> {
  const secret = Deno.env.get('TURNSTILE_SECRET_KEY');
  if (!secret) return Deno.env.get('ALLOW_NO_CAPTCHA') === 'true';
  if (!token) return false;
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ secret, response: token, remoteip: ip }),
  });
  const data = (await res.json()) as { success?: boolean };
  return data.success === true;
}

async function allowed(key: string, windowSeconds: number, max: number): Promise<boolean> {
  const { data, error } = await supabase.rpc('hit_rate_limit', { p_key: key, p_window_seconds: windowSeconds, p_max: max });
  return !error && data === true;   // falha fecha (nega)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  // O gateway Cloudflare deve fornecer o IP real do cliente.
  // Não confiar em x-forwarded-for, que pode conter valores enviados pelo cliente.
 const forwardedIp = req.headers.get('cf-connecting-ip')?.trim();

const supabaseHost = (() => {
  try {
    return new URL(Deno.env.get('SUPABASE_URL') ?? '').hostname;
  } catch {
    return '';
  }
})();

const isLocalDevelopment = ['kong', 'localhost', '127.0.0.1'].includes(supabaseHost);

const ip = forwardedIp || (isLocalDevelopment ? 'local-development' : null);

if (!ip || ip.length > 45 || ip.includes(',')) {
  return json(503, { error: 'client_ip_unavailable' });
}
  let parsed: z.infer<typeof schema>;
  try {
    parsed = schema.parse(await req.json());
  } catch {
    return json(400, { error: 'invalid_input' });
  }

  const [windowSeconds, max] = parsed.action === 'create' ? [3600, 10] : [60, 120];   // provisório
  if (!(await allowed(`ip:${ip}:${parsed.action}`, windowSeconds, max))) return json(429, { error: 'rate_limited' });

  try {
    switch (parsed.action) {
      case 'discover': {
        const { data, error } = await supabase.rpc('discover_public_barbershops', { p_query: parsed.query, p_limit: 40 });
        if (error) throw error;
        return json(200, { barbershops: data ?? [] });
      }
      case 'barbershop': {
        const { data, error } = await supabase.rpc('get_public_barbershop', { p_slug: parsed.slug });
        if (error) throw error;
        return data ? json(200, data) : json(404, { error: 'not_found' });
      }
      case 'slots': {
        const { data, error } = await supabase.rpc('get_public_available_slots_multi_services', {
          p_barbershop_id: parsed.barbershopId, p_professional_id: parsed.professionalId, p_service_ids: parsed.serviceIds, p_date: parsed.date });
        if (error) throw error;
        return json(200, { slots: data });
      }
      case 'create': {
        const phone = normalizePhone(parsed.phone);
        if (!phone) return json(400, { error: 'invalid_phone' });
        if (!(await verifyCaptcha(parsed.captchaToken, ip))) return json(403, { error: 'captcha_failed' });
        if (!(await allowed(`phone:${phone}:create`, 3600, 5))) return json(429, { error: 'rate_limited' });
        const { data, error } = await supabase.rpc('create_public_appointment_multi_services', {
          p_barbershop_id: parsed.barbershopId, p_professional_id: parsed.professionalId, p_service_ids: parsed.serviceIds,
          p_starts_at: parsed.startsAt, p_name: parsed.name, p_phone: phone,
          p_whatsapp_consent: parsed.whatsappConsent, p_consent_source: parsed.whatsappConsent ? 'public_booking_form' : null });
        if (error) throw error;
        const row = Array.isArray(data) ? data[0] : data;
        return json(201, { appointmentId: row.appointment_id, accessToken: row.access_token, expiresAt: row.expires_at });
      }
      case 'get': {
        const { data, error } = await supabase.rpc('get_appointment_by_token', { p_token: parsed.token });
        if (error) throw error;
        return json(200, Array.isArray(data) ? data[0] : data);
      }
      case 'cancel': {
        const { error } = await supabase.rpc('cancel_appointment_by_token', { p_token: parsed.token });
        if (error) throw error;
        return json(200, { ok: true });
      }
      case 'reschedule': {
        const { data, error } = await supabase.rpc('request_appointment_reschedule', { p_token: parsed.token, p_new_starts_at: parsed.startsAt });
        if (error) throw error;
        const row = Array.isArray(data) ? data[0] : data;
        return json(201, { appointmentId: row.appointment_id, accessToken: row.access_token, expiresAt: row.expires_at });
      }
    }
  } catch (e) {
    const message = (e as { message?: string }).message ?? '';
    const key = Object.keys(ERROR_STATUS).find((k) => message.includes(k));
    if (key) {
      const [status, text] = ERROR_STATUS[key]!;
      return json(status, { error: key, message: text });
    }
    console.error('public-booking error', message);   // nunca registrar tokens/telefones
    return json(500, { error: 'internal_error' });
  }
});
