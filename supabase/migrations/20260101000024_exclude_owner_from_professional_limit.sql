-- The shop owner may also appear as a professional, but must not consume
-- one of the plan's professional seats. Manual professionals (membership_id IS NULL)
-- and invited barber memberships continue to count.
create or replace function private.professionals_capacity_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan uuid;
  v_max integer;
  v_count integer;
begin
  if not new.active then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.active then
      return new;
    end if;
  end if;

  select s.plan_id
    into v_plan
    from public.subscriptions s
   where s.barbershop_id = new.barbershop_id
     and s.status <> 'cancelled'
   for update;

  if not found or not private.is_subscription_operational(new.barbershop_id) then
    raise exception 'subscription_not_operational' using errcode = 'BF402';
  end if;

  if v_plan is not null then
    select p.max_professionals
      into v_max
      from public.plans p
     where p.id = v_plan;

    if v_max is not null then
      select count(*)
        into v_count
        from public.professionals pr
        left join public.memberships pm
          on pm.barbershop_id = pr.barbershop_id
         and pm.id = pr.membership_id
       where pr.barbershop_id = new.barbershop_id
         and pr.active
         and pr.id <> new.id
         and (pr.membership_id is null or pm.role is distinct from 'owner');

      if v_count >= v_max then
        raise exception 'professional_limit_reached' using errcode = 'BF403';
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.professionals_capacity_guard() from public, anon, authenticated;
