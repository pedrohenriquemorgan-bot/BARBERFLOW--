-- Metas financeiras mensais por barbearia.
create table public.financial_goals (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops(id) on delete restrict,
  goal_kind text not null check (goal_kind in ('income','expense_limit','profit')),
  period_start date not null,
  target_amount numeric(14,2) not null check (target_amount > 0),
  notes text check (notes is null or char_length(notes)<=500),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_goals_shop_id_key unique(barbershop_id,id),
  constraint financial_goals_period_month check (extract(day from period_start)=1),
  constraint financial_goals_unique unique(barbershop_id,goal_kind,period_start)
);
alter table public.financial_goals enable row level security;
revoke all on public.financial_goals from anon,authenticated;
grant select on public.financial_goals to authenticated;
create policy financial_goals_select_owner on public.financial_goals
 for select to authenticated using(private.has_barbershop_role(barbershop_id,'owner'));
create trigger financial_goals_updated_at before update on public.financial_goals
 for each row execute function private.set_updated_at();
create trigger financial_goals_audit after insert or update on public.financial_goals
 for each row execute function private.audit_row_change();

create or replace function public.financial_save_goal(
 p_barbershop_id uuid,p_goal_kind text,p_period_start date,p_target_amount numeric,p_notes text default null
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare v_id uuid;
begin
 if not private.has_barbershop_role(p_barbershop_id,'owner') then
  raise exception 'forbidden' using errcode='42501';
 end if;
 perform private.assert_operational(p_barbershop_id);
 if p_goal_kind not in ('income','expense_limit','profit')
   or p_period_start is null or extract(day from p_period_start)<>1
   or p_target_amount is null or p_target_amount<=0 or p_target_amount>999999999999.99
   or char_length(coalesce(p_notes,''))>500 then
  raise exception 'invalid_input' using errcode='22023';
 end if;
 insert into public.financial_goals(barbershop_id,goal_kind,period_start,target_amount,notes,created_by)
 values(p_barbershop_id,p_goal_kind,p_period_start,round(p_target_amount,2),nullif(btrim(p_notes),''),(select auth.uid()))
 on conflict(barbershop_id,goal_kind,period_start) do update
 set target_amount=excluded.target_amount,notes=excluded.notes
 returning id into v_id;
 return v_id;
end;
$$;
revoke all on function public.financial_save_goal(uuid,text,date,numeric,text) from public,anon;
grant execute on function public.financial_save_goal(uuid,text,date,numeric,text) to authenticated;
