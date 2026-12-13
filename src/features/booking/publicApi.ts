import { z } from 'zod';
import { env } from '@/shared/lib/env';

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
  }
}

async function call<T>(body: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
  const res = await fetch(`${env.VITE_SUPABASE_URL}/functions/v1/public-booking`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: env.VITE_SUPABASE_ANON_KEY,
      Authorization: `Bearer ${env.VITE_SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify(body),
  });
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data as { error?: string; message?: string };
    throw new ApiError(res.status, err.error ?? 'error', err.message ?? 'Não foi possível concluir. Tente novamente.');
  }
  return schema.parse(data);
}

const serviceSchema = z.object({
  service_id: z.string().uuid(), name: z.string(), description: z.string().nullable(),
  price: z.number(), duration_minutes: z.number(),
});
const barbershopSchema = z.object({
  barbershop: z.object({
    id: z.string().uuid(), name: z.string(), slug: z.string(), description: z.string().nullable(), phone: z.string().nullable(),
    address: z.string().nullable(), instagram_url: z.string().nullable().optional(), postal_code: z.string().nullable().optional(),
    street: z.string().nullable().optional(), street_number: z.string().nullable().optional(),
    address_complement: z.string().nullable().optional(), neighborhood: z.string().nullable().optional(),
    city: z.string().nullable().optional(), state: z.string().nullable().optional(),
    latitude: z.number().nullable().optional(), longitude: z.number().nullable().optional(),
    logo_url: z.string().nullable(), cover_url: z.string().nullable(), timezone: z.string(),
  }),
  professionals: z.array(z.object({
    id: z.string().uuid(), display_name: z.string(), bio: z.string().nullable(), avatar_url: z.string().nullable(),
    services: z.array(serviceSchema),
  })),
});
export type PublicBarbershop = z.infer<typeof barbershopSchema>;

const slotsSchema = z.object({
  slots: z.array(z.object({ slot_starts_at: z.string(), slot_ends_at: z.string(), slot_price: z.number(), slot_duration_minutes: z.number() })),
});
const createdSchema = z.object({ appointmentId: z.string().uuid(), accessToken: z.string(), expiresAt: z.string() });
const appointmentSchema = z.object({
  status: z.enum(['pending', 'confirmed', 'rejected', 'cancelled', 'expired', 'completed', 'no_show']),
  starts_at: z.string(), ends_at: z.string(), service_name: z.string(), professional_name: z.string(),
  barbershop_name: z.string(), barbershop_slug: z.string(), expires_at: z.string().nullable(), can_cancel: z.boolean(),
});
export type PublicAppointment = z.infer<typeof appointmentSchema>;

const discoverySchema = z.object({ barbershops: z.array(z.object({
  id: z.string().uuid(), name: z.string(), slug: z.string(), description: z.string().nullable(),
  address: z.string().nullable(), phone: z.string().nullable(), instagram_url: z.string().nullable(),
  city: z.string().nullable(), state: z.string().nullable(), logo_url: z.string().nullable(), cover_url: z.string().nullable(),
})) });
export type PublicBarbershopCard = z.infer<typeof discoverySchema>['barbershops'][number];

export const publicApi = {
  discover: (query = '') => call({ action: 'discover', query }, discoverySchema),
  barbershop: (slug: string) => call({ action: 'barbershop', slug }, barbershopSchema),
  slots: (p: { barbershopId: string; professionalId: string; serviceIds: string[]; date: string }) =>
    call({ action: 'slots', ...p }, slotsSchema),
  create: (p: { barbershopId: string; professionalId: string; serviceIds: string[]; startsAt: string; name: string; phone: string;
                whatsappConsent: boolean; captchaToken?: string }) => call({ action: 'create', ...p }, createdSchema),
  get: (token: string) => call({ action: 'get', token }, appointmentSchema),
  cancel: (token: string) => call({ action: 'cancel', token }, z.object({ ok: z.literal(true) })),
};
