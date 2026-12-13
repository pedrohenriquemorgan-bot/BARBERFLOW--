import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { createBarbershop, describeCreateBarbershopError, isValidBrazilianPhone } from '@/features/barbershops/api';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { useAuth } from '@/features/auth/AuthProvider';
import { SLUG_REGEX, slugify } from '@/shared/lib/slug';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { TextField } from '@/shared/ui/TextField';
import { CenteredCard } from '@/shared/ui/Screen';

const schema = z.object({
  name: z.string().trim().min(2, 'Informe o nome da barbearia.').max(120),
  slug: z.string().trim().min(3, 'Mínimo de 3 caracteres.').max(60)
    .regex(SLUG_REGEX, 'Use letras minúsculas, números e hífens.'),
  phone: z.string().trim().min(10, 'Informe o telefone com DDD.').max(25).refine(isValidBrazilianPhone, 'Informe um telefone brasileiro válido com DDD.'),
  postalCode: z.string().trim().regex(/^\d{5}-?\d{3}$/, 'Informe um CEP válido.'),
  street: z.string().trim().min(2, 'Informe a rua ou avenida.').max(180),
  streetNumber: z.string().trim().min(1, 'Informe o número.').max(30),
  addressComplement: z.string().trim().max(100).optional(),
  neighborhood: z.string().trim().min(2, 'Informe o bairro.').max(100),
  city: z.string().trim().min(2, 'Informe a cidade.').max(100),
  state: z.string().trim().regex(/^[A-Za-z]{2}$/, 'Use a sigla do estado, por exemplo SP.'),
  instagramUrl: z.string().trim().max(300).optional().or(z.literal(''))
    .refine((value) => !value || /^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9._]+\/?$/i.test(value), 'Informe um link válido do Instagram.'),
});
type Values = z.infer<typeof schema>;

// Mantém o limite provisório definido no banco e na documentação do produto.
const MAX_OWNED_BARBERSHOPS = 3;

export function OnboardingPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { options, setActive } = useBarbershops();
  const { accountType } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const ownedBarbershopCount = options.filter((option) => option.membership.role === 'owner').length;
  const reachedOwnershipLimit = ownedBarbershopCount >= MAX_OWNED_BARBERSHOPS;
  const { register, handleSubmit, setValue, getFieldState, formState } = useForm<Values>({
    resolver: zodResolver(schema),
  });

  if (accountType === 'barber') return <Navigate to="/barbeiro/entrar" replace />;

  if (reachedOwnershipLimit) {
    return (
      <CenteredCard title="Limite de barbearias atingido" subtitle={`Esta conta já administra ${MAX_OWNED_BARBERSHOPS} barbearias. Para administrar outra, use uma conta diferente ou solicite orientação ao suporte.`}>
        <Link to="/app" className="text-sm font-semibold text-brand-700 underline">Voltar ao painel</Link>
      </CenteredCard>
    );
  }

  const nameField = register('name');

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      const id = await createBarbershop(values);
      await queryClient.invalidateQueries({ queryKey: ['memberships'] });
      setActive(id);
      navigate('/app', { replace: true });
    } catch (e) {
      setError(describeCreateBarbershopError(e as { code?: string; message?: string }));
    }
  });

  return (
    <CenteredCard title="Criar sua barbearia" subtitle="Esses dados aparecerão na página pública para seus clientes.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <TextField
          label="Nome da barbearia"
          autoComplete="organization"
          error={formState.errors.name?.message}
          {...nameField}
          onChange={(e) => {
            void nameField.onChange(e);
            if (!getFieldState('slug').isDirty) setValue('slug', slugify(e.target.value));
          }}
        />
        <TextField
          label="Endereço da página"
          hint="Sua página ficará em /b/seu-endereço"
          error={formState.errors.slug?.message}
          {...register('slug')}
        />

        <div className="border-t border-slate-200 pt-4">
          <h2 className="text-sm font-bold text-slate-900">Localização da barbearia</h2>
          <p className="mt-1 text-xs text-slate-500">O endereço completo é obrigatório para que clientes encontrem sua unidade.</p>
        </div>
        <TextField label="CEP" placeholder="00000-000" autoComplete="postal-code" error={formState.errors.postalCode?.message} {...register('postalCode')} />
        <TextField label="Rua ou avenida" autoComplete="address-line1" error={formState.errors.street?.message} {...register('street')} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Número" placeholder="123 ou s/n" error={formState.errors.streetNumber?.message} {...register('streetNumber')} />
          <TextField label="Complemento (opcional)" placeholder="Sala, loja..." error={formState.errors.addressComplement?.message} {...register('addressComplement')} />
        </div>
        <TextField label="Bairro" autoComplete="address-level3" error={formState.errors.neighborhood?.message} {...register('neighborhood')} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Cidade" autoComplete="address-level2" error={formState.errors.city?.message} {...register('city')} />
          <TextField label="Estado (UF)" placeholder="SP" maxLength={2} autoComplete="address-level1" error={formState.errors.state?.message} {...register('state', { setValueAs: (v: string) => v.toUpperCase() })} />
        </div>

        <div className="border-t border-slate-200 pt-4">
          <h2 className="text-sm font-bold text-slate-900">Contato público</h2>
          <p className="mt-1 text-xs text-slate-500">Essas informações ficarão visíveis aos clientes na página da barbearia.</p>
        </div>
        <TextField label="Telefone para contato com DDD" type="tel" placeholder="(11) 99999-9999" autoComplete="tel" error={formState.errors.phone?.message} {...register('phone')} />
        <TextField label="Link do Instagram (opcional)" type="url" placeholder="https://www.instagram.com/suabarbearia" error={formState.errors.instagramUrl?.message} {...register('instagramUrl')} />

        <Button type="submit" loading={formState.isSubmitting} className="w-full">Criar barbearia</Button>
      </form>
      {options.length > 0 ? <Link to="/app" className="text-sm font-medium text-brand-700 underline">Voltar ao painel</Link> : null}
    </CenteredCard>
  );
}
