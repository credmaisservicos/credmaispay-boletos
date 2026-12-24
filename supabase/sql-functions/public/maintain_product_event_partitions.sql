CREATE OR REPLACE FUNCTION public.maintain_product_event_partitions() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  return private.rotate_product_event_partitions();
end;
$$;
