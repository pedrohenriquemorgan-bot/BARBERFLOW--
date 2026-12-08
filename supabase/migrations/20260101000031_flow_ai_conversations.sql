create table public.flow_ai_conversations (
 id uuid primary key default gen_random_uuid(),
 barbershop_id uuid not null references public.barbershops(id) on delete restrict,
 user_id uuid not null references public.profiles(id) on delete restrict,
 title text not null default 'Nova conversa' check(char_length(title)<=120),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint flow_ai_conversations_shop_id_key unique(barbershop_id,id)
);
create table public.flow_ai_messages (
 id uuid primary key default gen_random_uuid(),
 barbershop_id uuid not null,
 conversation_id uuid not null,
 user_id uuid not null references public.profiles(id) on delete restrict,
 role text not null check(role in ('user','assistant')),
 content text not null check(char_length(content) between 1 and 12000),
 created_at timestamptz not null default now(),
 constraint flow_ai_messages_conversation_fk foreign key(barbershop_id,conversation_id)
  references public.flow_ai_conversations(barbershop_id,id) on delete cascade
);
create index flow_ai_conversations_owner_idx on public.flow_ai_conversations(barbershop_id,user_id,updated_at desc);
create index flow_ai_messages_history_idx on public.flow_ai_messages(conversation_id,created_at);
alter table public.flow_ai_conversations enable row level security;
alter table public.flow_ai_messages enable row level security;
revoke all on public.flow_ai_conversations,public.flow_ai_messages from anon,authenticated;
grant select on public.flow_ai_conversations,public.flow_ai_messages to authenticated;
create policy flow_ai_conversations_owner_select on public.flow_ai_conversations
 for select to authenticated using(user_id=(select auth.uid()) and private.has_barbershop_role(barbershop_id,'owner'));
create policy flow_ai_messages_owner_select on public.flow_ai_messages
 for select to authenticated using(user_id=(select auth.uid()) and private.has_barbershop_role(barbershop_id,'owner'));
create trigger flow_ai_conversations_updated_at before update on public.flow_ai_conversations
 for each row execute function private.set_updated_at();
