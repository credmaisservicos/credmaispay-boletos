CREATE OR REPLACE FUNCTION public.coordinator_save_seller(p_user_id uuid, p_full_name text, p_phone text, p_active boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_coord public.field_agents;
  v_role text;
  v_existing public.field_agents;
begin
  select * into v_coord from public.field_agents where user_id = (select private.current_field_agent()) and kind = 'coordinator';
  if not found then raise exception 'coordinator required' using errcode = '42501'; end if;
  if p_full_name is null or length(trim(p_full_name)) not between 3 and 120 then raise exception 'invalid name' using errcode = '22023'; end if;
  select role into v_role from public.user_memberships where user_id = p_user_id;
  select * into v_existing from public.field_agents where user_id = p_user_id;
  if found then
    -- Only sellers already in this team can be changed (name, phone, active); the rate stays.
    if v_existing.kind <> 'seller' or v_existing.coordinator_id <> v_coord.user_id then raise exception 'not in your team' using errcode = '42501'; end if;
    update public.field_agents set full_name = trim(p_full_name), phone = nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), ''),
      active = coalesce(p_active, true), updated_at = now() where user_id = p_user_id;
    update public.user_memberships set active = coalesce(p_active, true) where user_id = p_user_id and role = 'field_agent';
  else
    if v_role is not null then raise exception 'user has another panel' using errcode = '22023'; end if;
    insert into public.user_memberships (user_id, role, store_id, active) values (p_user_id, 'field_agent', null, true);
    insert into public.field_agents (user_id, kind, coordinator_id, full_name, phone, commission_rate_bps, active)
    values (p_user_id, 'seller', v_coord.user_id, trim(p_full_name), nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), ''), v_coord.seller_rate_bps, true);
  end if;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'field_agent_by_coordinator', 'user_id', p_user_id, 'active', p_active));
end; $$;
