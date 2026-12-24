CREATE OR REPLACE FUNCTION public.issue_collection_payment_link(p_sale_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not exists (
    select 1 from public.collection_send_claims c
    where c.sale_id=p_sale_id and c.day=(now() at time zone 'America/Sao_Paulo')::date
  ) then return null; end if;
  return private.issue_payment_link(p_sale_id,'reminder');
end;
$$;
