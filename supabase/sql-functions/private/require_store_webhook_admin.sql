CREATE OR REPLACE FUNCTION private.require_store_webhook_admin(p_store uuid, p_write boolean) RETURNS void
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
begin
  if p_store is null or (select private.current_store_id()) is distinct from p_store
    or (select auth.uid()) is null or not (select private.is_store_admin()) then
    raise exception 'unit administrator required' using errcode='42501';
  end if;
  if p_write and not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
end;
$$;
