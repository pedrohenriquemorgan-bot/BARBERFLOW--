import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { supabase } from '@/shared/lib/supabase';
import { useBarbershops } from '@/features/barbershops/BarbershopContext';
import { Alert } from '@/shared/ui/Alert';
import { Button } from '@/shared/ui/Button';
import { FullPageMessage } from '@/shared/ui/Screen';

const noteSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  content: z.string(),
  updated_at: z.string(),
});
type Note = z.infer<typeof noteSchema>;

export function NotesPage() {
  const { active } = useBarbershops();
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [formOpen, setFormOpen] = useState(false);

  const professional = useQuery({
    queryKey: ['my-professional', active?.barbershop.id, active?.membership.id],
    enabled: Boolean(active && active.membership.role === 'barber'),
    queryFn: async () => {
      const { data, error } = await supabase.from('professionals')
        .select('id')
        .eq('barbershop_id', active!.barbershop.id)
        .eq('membership_id', active!.membership.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const notes = useQuery({
    queryKey: ['professional-notes', active?.barbershop.id, professional.data?.id],
    enabled: Boolean(active && professional.data?.id),
    queryFn: async (): Promise<Note[]> => {
      const { data, error } = await supabase.from('professional_notes')
        .select('id,title,content,updated_at')
        .eq('barbershop_id', active!.barbershop.id)
        .eq('professional_id', professional.data!.id)
        .order('updated_at', { ascending: false });
      if (error) throw error;
      return z.array(noteSchema).parse(data);
    },
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!active || !professional.data?.id) throw new Error('Profissional não encontrado.');
      const values = { title: title.trim(), content: content.trim() };
      if (!values.title) throw new Error('Informe um título para a anotação.');
      const result = editingId
        ? await supabase.from('professional_notes').update(values).eq('id', editingId).eq('barbershop_id', active.barbershop.id)
        : await supabase.from('professional_notes').insert({
            ...values, barbershop_id: active.barbershop.id, professional_id: professional.data.id,
          });
      if (result.error) throw result.error;
    },
    onSuccess: async () => {
      setEditingId(null);
      setTitle('');
      setContent('');
      setFormOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['professional-notes', active?.barbershop.id] });
    },
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('professional_notes').delete()
        .eq('id', id).eq('barbershop_id', active!.barbershop.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['professional-notes', active?.barbershop.id] });
    },
  });

  const startEdit = (note: Note) => {
    setEditingId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setFormOpen(true);
  };

  if (!active) return <FullPageMessage>Carregando…</FullPageMessage>;
  if (active.membership.role !== 'barber') {
    return <FullPageMessage>As anotações são uma área privada de cada profissional.</FullPageMessage>;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#d6a77e]">ESPAÇO PESSOAL</p>
          <h1 className="mt-1 text-2xl font-bold text-[#f2f0eb] sm:text-3xl">Minhas anotações</h1>
          <p className="mt-2 text-sm text-[#918d85]">Um espaço privado para organizar lembretes e observações do seu trabalho.</p>
        </div>
        <Button onClick={() => {
          setEditingId(null); setTitle(''); setContent(''); setFormOpen((open) => !open);
        }}>{formOpen ? 'Fechar' : 'Nova anotação'}</Button>
      </header>

      <div className="rounded-2xl border border-[#76543b]/30 bg-[#30271f]/50 p-4 text-sm text-[#d6c1ad]">
        Suas anotações são privadas. Outros profissionais e o proprietário da barbearia não podem consultá-las.
      </div>

      {professional.isLoading ? <p className="text-sm text-[#918d85]">Carregando seu perfil profissional…</p> : null}
      {professional.isError ? <Alert>Não foi possível localizar seu perfil profissional.</Alert> : null}
      {notes.isError ? <Alert>Não foi possível carregar suas anotações.</Alert> : null}
      {save.isError ? <Alert>{save.error instanceof Error ? save.error.message : 'Não foi possível salvar a anotação.'}</Alert> : null}
      {remove.isError ? <Alert>Não foi possível excluir a anotação.</Alert> : null}

      {formOpen ? (
        <form className="space-y-4 rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5" onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}>
          <h2 className="font-semibold text-[#f2f0eb]">{editingId ? 'Editar anotação' : 'Nova anotação'}</h2>
          <label className="block text-sm font-medium text-[#d0ccc4]">
            Título
            <input maxLength={120} required value={title} onChange={(event) => setTitle(event.target.value)}
              className="mt-2 min-h-11 w-full rounded-xl border border-[#3a3c3d] bg-[#252728] px-3 text-sm text-[#f2f0eb] outline-none focus:border-[#c58a5a]" />
          </label>
          <label className="block text-sm font-medium text-[#d0ccc4]">
            Anotação
            <textarea maxLength={10000} rows={6} value={content} onChange={(event) => setContent(event.target.value)}
              placeholder="Escreva seu lembrete ou observação…"
              className="mt-2 w-full rounded-xl border border-[#3a3c3d] bg-[#252728] p-3 text-sm text-[#f2f0eb] outline-none focus:border-[#c58a5a]" />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={save.isPending} disabled={!title.trim()}>Salvar anotação</Button>
            <Button type="button" variant="secondary" onClick={() => { setFormOpen(false); setEditingId(null); }}>Cancelar</Button>
          </div>
        </form>
      ) : null}

      {notes.isLoading ? <p className="text-sm text-[#918d85]">Carregando anotações…</p> : null}
      {notes.data?.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {notes.data.map((note) => (
            <article key={note.id} className="rounded-2xl border border-[#3a3c3d] bg-[#1c1d1e] p-5">
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-semibold text-[#f2f0eb]">{note.title}</h2>
                <span className="shrink-0 text-[11px] text-[#918d85]">
                  {new Date(note.updated_at).toLocaleDateString('pt-BR')}
                </span>
              </div>
              <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[#c8c4bc]">{note.content || 'Sem conteúdo.'}</p>
              <div className="mt-4 flex gap-2 border-t border-[#3a3c3d] pt-3">
                <Button variant="secondary" onClick={() => startEdit(note)}>Editar</Button>
                <Button variant="secondary" loading={remove.isPending} onClick={() => {
                  if (window.confirm('Excluir esta anotação?')) remove.mutate(note.id);
                }}>Excluir</Button>
              </div>
            </article>
          ))}
        </div>
      ) : null}
      {!notes.isLoading && !notes.isError && notes.data?.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#484a4b] bg-[#1c1d1e] px-5 py-12 text-center">
          <p className="font-semibold text-[#e3e0d9]">Nenhuma anotação ainda</p>
          <p className="mt-2 text-sm text-[#918d85]">Crie sua primeira anotação para começar.</p>
        </div>
      ) : null}
    </div>
  );
}
