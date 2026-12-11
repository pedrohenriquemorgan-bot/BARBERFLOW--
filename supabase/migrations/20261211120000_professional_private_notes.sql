-- Anotações privadas: somente o profissional vinculado pode acessar as próprias notas.
-- O proprietário não recebe acesso, mesmo quando possui vínculo de profissional na mesma barbearia.

create table public.professional_notes (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  professional_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  content text not null default '' check (char_length(content) <= 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint professional_notes_professional_fk
    foreign key (barbershop_id, professional_id)
    references public.professionals (barbershop_id, id) on delete cascade
);

alter table public.professional_notes enable row level security;
revoke all on table public.professional_notes from anon, authenticated;

create index professional_notes_owner_idx
  on public.professional_notes (barbershop_id, professional_id, updated_at desc);

create trigger professional_notes_set_updated_at
  before update on public.professional_notes
  for each row execute function private.set_updated_at();

grant select, delete on public.professional_notes to authenticated;
grant insert (barbershop_id, professional_id, title, content)
  on public.professional_notes to authenticated;
grant update (title, content) on public.professional_notes to authenticated;

create policy professional_notes_select_own
  on public.professional_notes for select to authenticated
  using (
    private.is_own_professional(barbershop_id, professional_id)
    and not private.has_barbershop_role(barbershop_id, 'owner')
  );

create policy professional_notes_insert_own
  on public.professional_notes for insert to authenticated
  with check (
    private.is_own_professional(barbershop_id, professional_id)
    and not private.has_barbershop_role(barbershop_id, 'owner')
    and private.is_subscription_operational(barbershop_id)
  );

create policy professional_notes_update_own
  on public.professional_notes for update to authenticated
  using (
    private.is_own_professional(barbershop_id, professional_id)
    and not private.has_barbershop_role(barbershop_id, 'owner')
    and private.is_subscription_operational(barbershop_id)
  )
  with check (
    private.is_own_professional(barbershop_id, professional_id)
    and not private.has_barbershop_role(barbershop_id, 'owner')
  );

create policy professional_notes_delete_own
  on public.professional_notes for delete to authenticated
  using (
    private.is_own_professional(barbershop_id, professional_id)
    and not private.has_barbershop_role(barbershop_id, 'owner')
    and private.is_subscription_operational(barbershop_id)
  );

create trigger professional_notes_audit
  after insert or update or delete on public.professional_notes
  for each row execute function private.audit_row_change();
