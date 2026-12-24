CREATE OR REPLACE FUNCTION private.auto_assign_application() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_user uuid;
begin
  if new.status <> 'submitted' or (tg_op = 'UPDATE' and old.status = 'submitted') then return new; end if;
  if exists (select 1 from public.application_assignments where application_id = new.id) then return new; end if;
  v_user := private.single_credit_operator();
  if v_user is not null then
    insert into public.application_assignments (application_id, store_id, user_id, assigned_by)
    values (new.id, new.store_id, v_user, null)
    on conflict (application_id) do nothing;
    return new;
  end if;
  if not coalesce((select auto_assign_enabled from public.platform_settings where singleton), false) then return new; end if;
  select m.user_id into v_user
  from public.user_memberships m
  where m.role = 'operator' and m.active and coalesce(m.operator_role, 'admin') in ('admin', 'analyst')
  order by (select count(*) from public.application_assignments aa join public.applications a on a.id = aa.application_id
            where aa.user_id = m.user_id and a.status in ('submitted', 'in_review')), m.user_id
  limit 1;
  if v_user is not null then
    insert into public.application_assignments (application_id, store_id, user_id, assigned_by) values (new.id, new.store_id, v_user, null)
    on conflict (application_id) do nothing;
  end if;
  return new;
end$$;
