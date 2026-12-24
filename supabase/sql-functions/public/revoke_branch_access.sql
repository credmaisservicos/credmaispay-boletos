CREATE OR REPLACE FUNCTION public.revoke_branch_access(p_user_id uuid, p_store_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('settings')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if exists (select 1 from public.user_memberships where user_id = p_user_id and store_id = p_store_id) then return 'active_store'; end if;
  delete from public.store_branch_access where user_id = p_user_id and store_id = p_store_id;
  return 'ok';
end; $$;
