CREATE OR REPLACE FUNCTION private.lock_matrix_branch_parent(p_matrix uuid, p_owner uuid) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_matrix public.stores;
begin
  select * into v_matrix from public.stores where id=p_matrix for share;
  if not found or not private.matrix_branch_parent_ready(v_matrix) then
    raise exception 'matrix branch payout unavailable' using errcode='22023';
  end if;
  perform 1 from private.store_network_admins n join public.user_memberships m on m.user_id=n.user_id and m.store_id=n.store_id
  where n.store_id=p_matrix and n.user_id=p_owner and m.active and m.role='store_admin' for share of n,m;
  if not found then raise exception 'matrix branch administrator required' using errcode='42501'; end if;
end;
$$;
