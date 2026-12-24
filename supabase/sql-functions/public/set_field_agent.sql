CREATE OR REPLACE FUNCTION public.set_field_agent(p_user_id uuid, p_kind text, p_coordinator_id uuid, p_full_name text, p_phone text, p_rate_bps integer, p_override_bps integer, p_active boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_role text; v_existing public.field_agents;
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  select role into v_role from public.user_memberships where user_id = p_user_id for update;
  if v_role is not null and v_role <> 'field_agent' then raise exception 'user has another panel' using errcode = '22023'; end if;
  select * into v_existing from public.field_agents where user_id = p_user_id for update;
  if found and (v_existing.kind is distinct from p_kind
    or v_existing.coordinator_id is distinct from case when p_kind = 'seller' then p_coordinator_id end) then
    raise exception 'team change requires explicit reassignment action' using errcode = '22023';
  end if;
  if p_kind = 'seller' and not exists (select 1 from public.field_agents where user_id = p_coordinator_id and kind = 'coordinator') then
    raise exception 'coordinator not found' using errcode = '22023';
  end if;
  if p_kind = 'coordinator' and exists (select 1 from public.field_agents where user_id = p_user_id and kind = 'seller')
    or p_kind = 'seller' and exists (select 1 from public.field_agents where coordinator_id = p_user_id) then
    raise exception 'team change not allowed' using errcode = '22023';
  end if;
  insert into public.user_memberships (user_id, role, store_id, active) values (p_user_id, 'field_agent', null, coalesce(p_active, true))
  on conflict (user_id) do update set active = excluded.active;
  insert into public.field_agents (user_id, kind, coordinator_id, full_name, phone, commission_rate_bps, override_rate_bps, active)
  values (p_user_id, p_kind, case when p_kind = 'seller' then p_coordinator_id end, trim(p_full_name), nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), ''),
    p_rate_bps, case when p_kind = 'coordinator' then p_override_bps else 0 end, coalesce(p_active, true))
  on conflict (user_id) do update set full_name = excluded.full_name,
    phone = excluded.phone, commission_rate_bps = excluded.commission_rate_bps, override_rate_bps = excluded.override_rate_bps,
    active = excluded.active, updated_at = now()
  where public.field_agents.kind = excluded.kind
    and public.field_agents.coordinator_id is not distinct from excluded.coordinator_id;
  if not found then raise exception 'team change requires explicit reassignment action' using errcode = '22023'; end if;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'field_agent', 'user_id', p_user_id, 'kind', p_kind,
    'rate_bps', p_rate_bps, 'override_bps', p_override_bps, 'active', p_active));
end; $$;
