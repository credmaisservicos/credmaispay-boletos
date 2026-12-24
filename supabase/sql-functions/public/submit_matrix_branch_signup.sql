CREATE OR REPLACE FUNCTION public.submit_matrix_branch_signup(p_data jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_owner uuid:=(select auth.uid()); v_matrix uuid:=(select private.network_root_id()); v_request uuid;
begin
  if v_matrix is null or v_matrix is distinct from (select private.current_store_id()) then
    raise exception 'matrix branch administrator required' using errcode='42501';
  end if;
  perform private.lock_matrix_branch_parent(v_matrix,v_owner);
  v_request:=public.submit_unit_signup(p_data-array['payout_pix_key','payout_pix_key_type','parent_store_id','matrix_parent_store_id']);
  update public.store_signup_requests set matrix_parent_store_id=v_matrix where id=v_request;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_matrix,v_owner,'store.matrix_branch_requested',jsonb_build_object('request_id',v_request));
  return v_request;
end;
$$;
