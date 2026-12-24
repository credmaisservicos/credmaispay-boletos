CREATE OR REPLACE FUNCTION public.matrix_branch_payout_preview(p_request_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_matrix uuid; v_owner uuid; v_row public.stores; v_ready boolean;
begin
  if p_request_id is null then
    v_matrix:=(select private.network_root_id());
    if v_matrix is distinct from (select private.current_store_id()) then return null; end if;
  else
    if not (select private.operator_can('admin')) then raise exception 'operator admin required' using errcode='42501'; end if;
    select matrix_parent_store_id,owner_user_id into v_matrix,v_owner from public.store_signup_requests where id=p_request_id;
  end if;
  select * into v_row from public.stores where id=v_matrix;
  if not found then return null; end if;
  v_ready:=private.matrix_branch_parent_ready(v_row) and (p_request_id is null or exists(
    select 1 from private.store_network_admins n join public.user_memberships m on m.user_id=n.user_id and m.store_id=n.store_id
    where n.store_id=v_matrix and n.user_id=v_owner and m.active and m.role='store_admin'
  ));
  return jsonb_build_object('matrix_name',v_row.name,'pix_mask',case when v_ready then
    '••••'||case when length(v_row.payout_destination)>4 then right(v_row.payout_destination,4) else '' end end,
    'pix_type',case when v_ready then v_row.payout_pix_key_type end);
end;
$$;
