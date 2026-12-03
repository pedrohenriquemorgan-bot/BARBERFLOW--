import { z } from 'zod';

const schema = z.object({
  VITE_SUPABASE_URL: z.string().url(),
  VITE_SUPABASE_ANON_KEY: z.string().min(20),
  VITE_TURNSTILE_SITE_KEY: z.string().optional(),
});

const parsed = schema.safeParse(import.meta.env);
if (!parsed.success) {
  console.error('Detalhes da configuração:', parsed.error.issues);
  throw new Error('Configuração inválida. Consulte o Console.');
}

/** Barreira de segurança: recusa iniciar se uma chave privilegiada foi colocada no front. */
function assertNotPrivilegedKey(key: string): void {
  if (key.startsWith('sb_secret_')) {
    throw new Error('Chave secreta detectada no front. Use apenas a chave pública (anon/publishable).');
  }
  const parts = key.split('.');
  if (parts.length === 3 && parts[1]) {
    let role: string | undefined;
    try {
      const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string };
      role = payload.role;
    } catch {
      role = undefined;
    }
    if (role === 'service_role') {
      throw new Error('service_role detectada no front. Remova imediatamente e rotacione a chave.');
    }
  }
}
assertNotPrivilegedKey(parsed.data.VITE_SUPABASE_ANON_KEY);

export const env = parsed.data;
