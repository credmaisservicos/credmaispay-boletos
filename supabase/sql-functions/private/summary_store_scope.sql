CREATE OR REPLACE FUNCTION private.summary_store_scope(p_store_id uuid) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select private.is_operator()) then return p_store_id; end if;
  if (select private.current_store_id()) is null then raise exception 'access denied' using errcode = '42501'; end if;
  return (select private.current_store_id());
end;
$$;
