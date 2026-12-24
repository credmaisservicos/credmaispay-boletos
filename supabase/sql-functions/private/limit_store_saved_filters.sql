CREATE OR REPLACE FUNCTION private.limit_store_saved_filters() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform pg_advisory_xact_lock(hashtext('store_saved_filters:' || new.user_id::text || ':' || new.store_id::text || ':' || new.scope));
  if (select count(*) from public.store_saved_filters
      where user_id = new.user_id and store_id = new.store_id and scope = new.scope) >= 12 then
    raise exception 'too many saved filters' using errcode = '22023';
  end if;
  return new;
end; $$;
