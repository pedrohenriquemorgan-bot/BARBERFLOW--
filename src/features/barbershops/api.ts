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

export async function createBarbershop(input: { name: string; slug: string }): Promise<string> {
  const { data, error } = await supabase.rpc('create_barbershop', {
    p_name: input.name,
    p_slug: input.slug,
  });
  if (error) throw error;
  return z.string().uuid().parse(data);
}

export function describeCreateBarbershopError(error: { code?: string; message?: string }): string {
  if (error.message?.includes('slug_unavailable') || error.code === '23505') return 'Este endereço já está em uso. Escolha outro.';
  if (error.message?.includes('barbershop_limit_reached')) return 'Você atingiu o limite de barbearias para esta conta.';
  if (error.code === '23514') return 'Nome ou endereço inválido ou reservado. Use letras, números e hífens.';
  return 'Não foi possível criar a barbearia. Tente novamente.';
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
