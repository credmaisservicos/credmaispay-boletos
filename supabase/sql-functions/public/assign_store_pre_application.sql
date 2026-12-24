CREATE OR REPLACE FUNCTION public.assign_store_pre_application(p_id uuid, p_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id()); v_previous uuid;
begin
  if p_user_id is null or v_store is null or not (select private.store_can('propostas_ler'))
    or not (select private.store_can('propostas_unidade')) or not (select private.store_can('propostas_atribuir')) then
    raise exception 'assignment permission required' using errcode = '42501';
  end if;
  select assigned_staff_id into v_previous from public.pre_applications
    where id = p_id and store_id = v_store and status in ('new', 'opened') for update;
  if not found then raise exception 'form not found' using errcode = 'P0002'; end if;
  if not exists (
    select 1 from public.user_memberships m join public.stores s on s.id = v_store
    left join public.store_branch_access l on l.user_id = m.user_id and l.store_id = s.id
    where m.user_id = p_user_id and m.active and m.role in ('store_admin', 'store_staff')
      and case when m.store_id = s.id then private.staff_can(m.role, m.staff_profile, m.staff_permissions, s.staff_sees_own_only, 'propostas_ler')
        else private.staff_can(l.role, l.staff_profile, l.staff_permissions, s.staff_sees_own_only, 'propostas_ler') end
  ) then raise exception 'assignee has no access to the unit' using errcode = '22023'; end if;
  if v_previous is distinct from p_user_id then
    update public.pre_applications set assigned_staff_id = p_user_id where id = p_id;
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (v_store, (select auth.uid()), 'pre_application.assigned',
      jsonb_build_object('pre_application_id', p_id, 'previous_user_id', v_previous, 'user_id', p_user_id));
  end if;
end;
$$;
