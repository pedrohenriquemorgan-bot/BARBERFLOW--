import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { createBarbershop, describeCreateBarbershopError } from '@/features/barbershops/api';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { SLUG_REGEX, slugify } from '@/shared/lib/slug';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { TextField } from '@/shared/ui/TextField';
import { CenteredCard } from '@/shared/ui/Screen';

const schema = z.object({
  name: z.string().trim().min(2, 'Informe o nome da barbearia.').max(120),
  slug: z
    .string()
    .trim()
    .min(3, 'Mínimo de 3 caracteres.')
    .max(60)
    .regex(SLUG_REGEX, 'Use letras minúsculas, números e hífens.'),
});
type Values = z.infer<typeof schema>;

export function OnboardingPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { options, setActive } = useBarbershops();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, setValue, getFieldState, formState } = useForm<Values>({
    resolver: zodResolver(schema),
  });

  const nameField = register('name');

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      const id = await createBarbershop(values);
      await queryClient.invalidateQueries({ queryKey: ['memberships'] });
      setActive(id);
      navigate('/', { replace: true });
    } catch (e) {
      setError(describeCreateBarbershopError(e as { code?: string; message?: string }));
    }
  });

  return (
    <CenteredCard title="Criar sua barbearia">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <TextField
          label="Nome da barbearia"
          error={formState.errors.name?.message}
          {...nameField}
          onChange={(e) => {
            void nameField.onChange(e);
            if (!getFieldState('slug').isDirty) setValue('slug', slugify(e.target.value));
          }}
        />
        <TextField
          label="Endereço público"
          hint="Sua página ficará em /b/seu-endereço"
          error={formState.errors.slug?.message}
          {...register('slug')}
        />
        <Button type="submit" loading={formState.isSubmitting} className="w-full">Criar barbearia</Button>
      </form>
      {options.length > 0 ? <Link to="/" className="text-sm font-medium text-brand-700 underline">Voltar</Link> : null}
    </CenteredCard>
  );
}
