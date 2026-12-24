CREATE OR REPLACE FUNCTION public.reassign_field_seller(p_id uuid, p_coordinator_id uuid, p_previous_coordinator uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_seller public.field_agents; v_coordinator public.field_agents;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 300 or p_id = p_coordinator_id then raise exception 'invalid reassignment' using errcode = '22023'; end if;
  -- Same deterministic order for concurrent team changes. Historical commissions are never updated.
  perform 1 from public.field_agents where user_id in (p_id, p_coordinator_id) order by user_id for update;
  select * into v_seller from public.field_agents where user_id = p_id;
  select * into v_coordinator from public.field_agents where user_id = p_coordinator_id;
  if v_seller.user_id is null or v_seller.kind <> 'seller' or v_seller.coordinator_id is distinct from p_previous_coordinator
    or v_seller.coordinator_id = p_coordinator_id or v_coordinator.user_id is null or v_coordinator.kind <> 'coordinator' or not v_coordinator.active then raise exception 'team changed or coordinator invalid' using errcode = '22023'; end if;
  update public.field_agents set coordinator_id = p_coordinator_id, updated_at = now() where user_id = p_id;
  insert into public.audit_events(actor_id, event_type, details)
  values((select auth.uid()), 'field.seller_reassigned', jsonb_build_object('seller_id', p_id, 'previous_coordinator_id', v_seller.coordinator_id, 'coordinator_id', p_coordinator_id, 'reason', trim(p_reason)));
end $$;
