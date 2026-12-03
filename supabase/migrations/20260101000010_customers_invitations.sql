-- Clientes (base compartilhada por barbearia) e funções de equipe: convites e proprietário-profissional.
-- Dados sensíveis (e-mail, observações, consentimento) ficam em customer_details, legível só pelo proprietário (PR-07).
-- PE-13/PE-27 provisório: o barbeiro vê nome e telefone dos clientes; o histórico dele limita-se aos próprios agendamentos.

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customers_barbershop_phone_key unique (barbershop_id, phone),
  constraint customers_barbershop_id_key unique (barbershop_id, id)
);
alter table public.customers enable row level security;
revoke all on table public.customers from anon, authenticated;
create trigger customers_set_updated_at before update on public.customers for each row execute function private.set_updated_at();

create table public.customer_details (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null,
  customer_id uuid not null,
  email text check (email is null or char_length(email) <= 254),
  notes text check (notes is null or char_length(notes) <= 4000),
  whatsapp_consent boolean not null default false,
  whatsapp_consent_at timestamptz,
  whatsapp_consent_source text,
  updated_at timestamptz not null default now(),
  constraint cd_customer_fk foreign key (barbershop_id, customer_id) references public.customers (barbershop_id, id) on delete restrict,
  constraint cd_customer_key unique (customer_id),
  constraint cd_consent_proof check (not whatsapp_consent or (whatsapp_consent_at is not null and whatsapp_consent_source is not null))
);
alter table public.customer_details enable row level security;
revoke all on table public.customer_details from anon, authenticated;
create trigger cd_set_updated_at before update on public.customer_details for each row execute function private.set_updated_at();

create trigger customers_keys before update on public.customers for each row execute function private.catalog_keys_guard('barbershop_id','phone');
create trigger cd_keys before update on public.customer_details for each row execute function private.catalog_keys_guard('barbershop_id','customer_id');
create trigger customers_audit after insert or update or delete on public.customers for each row execute function private.audit_row_change();
-- notas e e-mail não vão para a auditoria (minimização LGPD)
create trigger cd_audit after insert or update or delete on public.customer_details for each row execute function private.audit_row_change('notes','email');

grant select on public.customers to authenticated;
grant update (name) on public.customers to authenticated;
create policy customers_select on public.customers for select to authenticated using (private.is_active_member(barbershop_id));
create policy customers_update on public.customers for update to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') and private.is_subscription_operational(barbershop_id))
  with check (private.has_barbershop_role(barbershop_id, 'owner'));

grant select on public.customer_details to authenticated;
grant update (email, notes) on public.customer_details to authenticated;
create policy cd_select on public.customer_details for select to authenticated using (private.has_barbershop_role(barbershop_id, 'owner'));
create policy cd_update on public.customer_details for update to authenticated
  using (private.has_barbershop_role(barbershop_id, 'owner') and private.is_subscription_operational(barbershop_id))
  with check (private.has_barbershop_role(barbershop_id, 'owner'));

-- ---------- proprietário atua como profissional (AP-16) ----------
create or replace function public.create_owner_professional(p_barbershop_id uuid, p_display_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_membership uuid; v_id uuid;
begin
  if not private.has_barbershop_role(p_barbershop_id, 'owner') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.assert_operational(p_barbershop_id);
  select m.id into v_membership from public.memberships m
   where m.barbershop_id = p_barbershop_id and m.user_id = (select auth.uid()) and m.role = 'owner';
  insert into public.professionals (barbershop_id, membership_id, display_name)
  values (p_barbershop_id, v_membership, btrim(p_display_name))
  returning id into v_id;       -- limite do plano verificado pelo trigger
  return v_id;
exception when unique_violation then
  raise exception 'professional_already_exists' using errcode = '23505';
end;
$$;
revoke all on function public.create_owner_professional(uuid, text) from public, anon;
grant execute on function public.create_owner_professional(uuid, text) to authenticated;

-- ---------- convites de barbeiros ----------
-- Validade de 72 h é PROVISÓRIA (veio de análise técnica, não do Mestre). O token bruto é devolvido uma única vez.
create or replace function public.create_barber_invitation(p_barbershop_id uuid, p_email text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_email text := private.normalize_email(p_email);
  v_raw text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not private.has_barbershop_role(p_barbershop_id, 'owner') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.assert_operational(p_barbershop_id);
  update public.invitations set status = 'revoked'
   where barbershop_id = p_barbershop_id and email = v_email and status = 'pending';
  insert into public.invitations (barbershop_id, email, token_hash, invited_by, expires_at)
  values (p_barbershop_id, v_email, encode(sha256(convert_to(v_raw, 'UTF8')), 'hex'),
          (select auth.uid()), now() + interval '72 hours');
  return v_raw;
end;
$$;
revoke all on function public.create_barber_invitation(uuid, text) from public, anon;
grant execute on function public.create_barber_invitation(uuid, text) to authenticated;

create or replace function public.revoke_barber_invitation(p_invitation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_shop uuid;
begin
  select barbershop_id into v_shop from public.invitations where id = p_invitation_id;
  if v_shop is null or not private.has_barbershop_role(v_shop, 'owner') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.invitations set status = 'revoked' where id = p_invitation_id and status = 'pending';
end;
$$;
revoke all on function public.revoke_barber_invitation(uuid) from public, anon;
grant execute on function public.revoke_barber_invitation(uuid) to authenticated;

-- Aceite: exige login, e-mail CONFIRMADO no Auth igual ao do convite, token válido e vigente. Erro único (sem enumeração).
create or replace function public.accept_barber_invitation(p_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_inv public.invitations%rowtype;
  v_email text; v_confirmed timestamptz; v_name text;
  v_membership uuid; v_professional uuid;
begin
  if v_uid is null then raise exception 'authentication required' using errcode = '28000'; end if;
  select u.email, u.email_confirmed_at into v_email, v_confirmed from auth.users u where u.id = v_uid;
  select * into v_inv from public.invitations
   where token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') for update;
  if not found or v_inv.status <> 'pending' or v_inv.expires_at <= now()
     or v_confirmed is null or private.normalize_email(v_email) <> v_inv.email then
    if found and v_inv.status = 'pending' and v_inv.expires_at <= now() then
      update public.invitations set status = 'expired' where id = v_inv.id;
    end if;
    raise exception 'invitation_invalid' using errcode = 'BF404';
  end if;
  perform private.assert_operational(v_inv.barbershop_id);
  if exists (select 1 from public.memberships m where m.barbershop_id = v_inv.barbershop_id and m.user_id = v_uid) then
    raise exception 'already_member' using errcode = '23505';
  end if;
  select coalesce(p.full_name, split_part(v_email, '@', 1)) into v_name from public.profiles p where p.id = v_uid;
  insert into public.memberships (barbershop_id, user_id, role, status, joined_at)
  values (v_inv.barbershop_id, v_uid, 'barber', 'active', now()) returning id into v_membership;
  insert into public.professionals (barbershop_id, membership_id, display_name)
  values (v_inv.barbershop_id, v_membership, left(v_name, 120)) returning id into v_professional; -- trigger aplica o limite do plano
  update public.invitations set status = 'accepted', accepted_by = v_uid, accepted_at = now() where id = v_inv.id;
  return v_professional;
end;
$$;
revoke all on function public.accept_barber_invitation(text) from public, anon;
grant execute on function public.accept_barber_invitation(text) to authenticated;
