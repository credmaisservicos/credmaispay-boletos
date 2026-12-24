CREATE OR REPLACE FUNCTION public.release_collection_send(p_sale_id uuid, p_channels text[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  delete from public.collection_send_claims
  where sale_id = p_sale_id and day = (now() at time zone 'America/Sao_Paulo')::date and channel = any (coalesce(p_channels, '{}'));
end;
$$;
