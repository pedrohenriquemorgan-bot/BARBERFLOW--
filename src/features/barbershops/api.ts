import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';

const membershipSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(['owner', 'barber']),
  status: z.enum(['active', 'pending', 'inactive']),
  barbershop: z
    .object({
      id: z.string().uuid(),
      name: z.string(),
      slug: z.string(),
      timezone: z.string(),
      status: z.enum(['active', 'suspended', 'closed']),
    })
    .nullable(),
});
export type Membership = z.infer<typeof membershipSchema>;

/** Lista os vínculos do usuário. O RLS garante que só retornam dados permitidos. */
export async function listMyMemberships(userId: string): Promise<Membership[]> {
  const { data, error } = await supabase
    .from('memberships')
    .select('id, role, status, barbershop:barbershops(id, name, slug, timezone, status)')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return z.array(membershipSchema).parse(data);
}

export interface CreateBarbershopInput {
  name: string;
  slug: string;
  phone: string;
  postalCode: string;
  street: string;
  streetNumber: string;
  addressComplement?: string;
  neighborhood: string;
  city: string;
  state: string;
  instagramUrl?: string;
}

export function normalizeBrazilianPhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) return `+${digits}`;
  if (digits.length === 10 || digits.length === 11) return `+55${digits}`;
  return value.trim();
}

export function isValidBrazilianPhone(value: string): boolean {
  return /^\+55[1-9]\d{9,10}$/.test(normalizeBrazilianPhone(value));
}

export async function createBarbershop(input: CreateBarbershopInput): Promise<string> {
  const { data, error } = await supabase.rpc('create_barbershop', {
    p_name: input.name.trim(),
    p_slug: input.slug.trim(),
    p_phone: normalizeBrazilianPhone(input.phone),
    p_postal_code: input.postalCode.replace(/\D/g, ''),
    p_street: input.street.trim(),
    p_street_number: input.streetNumber.trim(),
    p_address_complement: input.addressComplement?.trim() || null,
    p_neighborhood: input.neighborhood.trim(),
    p_city: input.city.trim(),
    p_state: input.state.trim().toUpperCase(),
    p_instagram_url: input.instagramUrl?.trim() || null,
  });
  if (error) throw error;
  return z.string().uuid().parse(data);
}

export function describeCreateBarbershopError(error: { code?: string; message?: string }): string {
  const message = error.message ?? '';
  if (message.includes('slug_unavailable') || error.code === '23505') return 'Este endereço já está em uso. Escolha outro.';
  if (message.includes('barbershop_limit_reached')) return 'Esta conta atingiu o limite de 3 barbearias administradas.';
  if (message.includes('business_account_required')) return 'Esta conta não está classificada como empresarial. A configuração de tipos de conta do BarberFlow precisa ser atualizada.';
  if (error.code === 'PGRST202' || /could not find the function.*create_barbershop|function public\.create_barbershop.*not found|schema cache/i.test(message)) {
    return 'O banco de dados do BarberFlow está desatualizado em relação ao aplicativo. As migrations pendentes precisam ser revisadas e aplicadas antes de criar a barbearia.';
  }
  if (message.includes('invalid_barbershop_contact_profile') || error.code === '23514') return 'Confira o telefone, o endereço, o CEP e o link do Instagram.';
  return 'Não foi possível criar a barbearia. Tente novamente. Se persistir, envie o código e a mensagem do erro ao suporte.';
}

const accessSchema = z.object({
  status: z.enum(['trialing', 'active', 'past_due', 'blocked', 'cancelled']),
  operational: z.boolean(),
  trial_ends_at: z.string().nullable(),
  current_period_end: z.string().nullable(),
});
export type SubscriptionAccess = z.infer<typeof accessSchema>;

/** Estado de acesso calculado pelo servidor. Sem linha = barbearia sem assinatura (não operacional). */
export async function getSubscriptionAccess(barbershopId: string): Promise<SubscriptionAccess | null> {
  const { data, error } = await supabase.rpc('my_subscription_access', { p_barbershop_id: barbershopId });
  if (error) throw error;
  const rows = z.array(accessSchema).parse(data);
  return rows[0] ?? null;
}
