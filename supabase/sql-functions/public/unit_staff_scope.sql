CREATE OR REPLACE FUNCTION public.unit_staff_scope(p_store_id uuid) RETURNS TABLE(user_id uuid, other_units integer)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  perform private.assert_unit_admin(p_store_id);
  return query
  select m.user_id, (case when m.store_id = p_store_id then 0 else 1 end
    + (select count(*) from public.store_branch_access l where l.user_id = m.user_id and l.store_id not in (p_store_id, m.store_id)))::integer
  from public.user_memberships m
  where m.role in ('store_admin', 'store_staff')
    and (m.store_id = p_store_id or exists (select 1 from public.store_branch_access l where l.user_id = m.user_id and l.store_id = p_store_id));
end;
$$;
