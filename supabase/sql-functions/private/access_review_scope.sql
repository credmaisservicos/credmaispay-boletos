CREATE OR REPLACE FUNCTION private.access_review_scope(p_area text) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id());
begin
  if p_area='operator' and (select private.operator_can('admin')) then return null; end if;
  if p_area='store' and v_store is not null and (select private.is_store_admin()) then return v_store; end if;
  raise exception 'access review requires an administrator' using errcode='42501';
end;
$$;
