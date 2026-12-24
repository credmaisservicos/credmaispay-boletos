CREATE OR REPLACE FUNCTION private.limit_operator_saved_filters() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform pg_advisory_xact_lock(hashtext('operator_saved_filters:' || new.user_id::text));
  if (select count(*) from public.operator_saved_filters where user_id = new.user_id) >= 10 then
    raise exception 'too many saved filters' using errcode = '22023';
  end if;
  return new;
end;
$$;
