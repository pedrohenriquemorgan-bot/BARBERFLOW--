import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { isValidBrazilianPhone, normalizeBrazilianPhone } from '@/features/barbershops/api';
import { supabase } from '@/shared/lib/supabase';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { TextField } from '@/shared/ui/TextField';
import { FullPageMessage } from '@/shared/ui/Screen';

const schema = z.object({
  phone: z.string().trim().min(10, 'Informe o telefone com DDD.').max(25).refine(isValidBrazilianPhone, 'Informe um telefone brasileiro válido com DDD.'),
  postalCode: z.string().trim().regex(/^\d{5}-?\d{3}$/, 'Informe um CEP válido.'),
  street: z.string().trim().min(2, 'Informe a rua ou avenida.').max(180),
  streetNumber: z.string().trim().min(1, 'Informe o número.').max(30),
  addressComplement: z.string().trim().max(100).optional(),
  neighborhood: z.string().trim().min(2, 'Informe o bairro.').max(100),
  city: z.string().trim().min(2, 'Informe a cidade.').max(100),
  state: z.string().trim().regex(/^[A-Za-z]{2}$/, 'Use a sigla do estado.'),
  instagramUrl: z.string().trim().max(300).optional().or(z.literal(''))
    .refine((value) => !value || /^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9._]+\/?$/i.test(value), 'Informe um link válido do Instagram.'),
});
type Values = z.infer<typeof schema>;

const profileSchema = z.object({
  phone: z.string().nullable(),
  postal_code: z.string().nullable(),
  street: z.string().nullable(),
  street_number: z.string().nullable(),
  address_complement: z.string().nullable(),
  neighborhood: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  instagram_url: z.string().nullable(),
});

export function ProfilePage() {
  const { active } = useBarbershops();
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const shopId = active?.barbershop.id;

  const profile = useQuery({
    queryKey: ['barbershop-profile', shopId],
    enabled: Boolean(shopId && active?.membership.role === 'owner'),
    queryFn: async () => {
      const { data, error } = await supabase.from('barbershops')
        .select('phone,postal_code,street,street_number,address_complement,neighborhood,city,state,instagram_url')
        .eq('id', shopId!)
        .single();
      if (error) throw error;
      return profileSchema.parse(data);
    },
  });

  const { register, handleSubmit, reset, formState } = useForm<Values>({
    resolver: zodResolver(schema),
  });

  useEffect(() => {
    if (!profile.data) return;
    reset({
      phone: profile.data.phone ?? '',
      postalCode: profile.data.postal_code ?? '',
      street: profile.data.street ?? '',
      streetNumber: profile.data.street_number ?? '',
      addressComplement: profile.data.address_complement ?? '',
      neighborhood: profile.data.neighborhood ?? '',
      city: profile.data.city ?? '',
      state: profile.data.state ?? '',
      instagramUrl: profile.data.instagram_url ?? '',
    });
  }, [profile.data, reset]);

  const update = useMutation({
    mutationFn: async (values: Values) => {
      if (!shopId) throw new Error('Barbearia não selecionada.');
      const postalCode = values.postalCode.replace(/\D/g, '');
      const state = values.state.toUpperCase();
      const address = [
        `${values.street.trim()}, ${values.streetNumber.trim()}`,
        values.addressComplement?.trim(),
        values.neighborhood.trim(),
        `${values.city.trim()} - ${state}`,
        postalCode,
      ].filter(Boolean).join(', ');
      const { error } = await supabase.from('barbershops').update({
        phone: normalizeBrazilianPhone(values.phone),
        postal_code: postalCode,
        street: values.street.trim(),
        street_number: values.streetNumber.trim(),
        address_complement: values.addressComplement?.trim() || null,
        neighborhood: values.neighborhood.trim(),
        city: values.city.trim(),
        state,
        address,
        instagram_url: values.instagramUrl?.trim() || null,
      }).eq('id', shopId).select('id').single();
      if (error) throw error;
    },
    onSuccess: async () => {
      setSaved(true);
      setErrorMessage(null);
      await queryClient.invalidateQueries({ queryKey: ['barbershop-profile', shopId] });
      await queryClient.invalidateQueries({ queryKey: ['memberships'] });
    },
    onError: (error) => {
      setSaved(false);
      setErrorMessage(error instanceof Error ? error.message : 'Não foi possível salvar o perfil.');
    },
  });

  if (!active) return <FullPageMessage>Selecione uma barbearia.</FullPageMessage>;
  if (active.membership.role !== 'owner') return <FullPageMessage>Somente o proprietário pode editar o perfil público.</FullPageMessage>;
  if (profile.isLoading) return <FullPageMessage>Carregando perfil…</FullPageMessage>;
  if (profile.isError || !profile.data) return <FullPageMessage>Não foi possível carregar o perfil da barbearia. Verifique se a migration de localização foi aplicada.</FullPageMessage>;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Perfil público</h1>
        <p className="mt-1 text-sm text-slate-500">Atualize o endereço e as formas de contato que os clientes verão na sua página.</p>
      </header>
      {saved ? <Alert tone="info">Perfil atualizado.</Alert> : null}
      {errorMessage ? <Alert>{errorMessage}</Alert> : null}
      <form onSubmit={handleSubmit((values) => { setSaved(false); update.mutate(values); })} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" noValidate>
        <h2 className="text-sm font-bold text-slate-900">Localização</h2>
        <TextField label="CEP" placeholder="00000-000" autoComplete="postal-code" error={formState.errors.postalCode?.message} {...register('postalCode')} />
        <TextField label="Rua ou avenida" autoComplete="address-line1" error={formState.errors.street?.message} {...register('street')} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Número" error={formState.errors.streetNumber?.message} {...register('streetNumber')} />
          <TextField label="Complemento (opcional)" error={formState.errors.addressComplement?.message} {...register('addressComplement')} />
        </div>
        <TextField label="Bairro" error={formState.errors.neighborhood?.message} {...register('neighborhood')} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Cidade" error={formState.errors.city?.message} {...register('city')} />
          <TextField label="Estado (UF)" maxLength={2} error={formState.errors.state?.message} {...register('state', { setValueAs: (value: string) => value.toUpperCase() })} />
        </div>
        <div className="border-t border-slate-200 pt-4">
          <h2 className="text-sm font-bold text-slate-900">Contato público</h2>
        </div>
        <TextField label="Telefone para contato com DDD" type="tel" autoComplete="tel" error={formState.errors.phone?.message} {...register('phone')} />
        <TextField label="Link do Instagram (opcional)" type="url" placeholder="https://www.instagram.com/suabarbearia" error={formState.errors.instagramUrl?.message} {...register('instagramUrl')} />
        <Button type="submit" loading={update.isPending} className="w-full">Salvar alterações</Button>
      </form>
    </div>
  );
}
