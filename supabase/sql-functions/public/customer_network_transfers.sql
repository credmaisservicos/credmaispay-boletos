CREATE OR REPLACE FUNCTION public.customer_network_transfers(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return (select coalesce(jsonb_agg(to_jsonb(q) order by (q.status in ('awaiting_consent','consented')) desc,q.requested_at desc,q.id),'[]'::jsonb) from (
    select t.id,t.status,t.requested_at,t.consented_at,t.completed_at,
      concat_ws(' · ',src.name,nullif(src.neighborhood,'')) as source_name,
      concat_ws(' · ',dst.name,nullif(dst.neighborhood,'')) as destination_name,
      coalesce(src.active and dst.active and src.parent_store_id=t.matrix_id and dst.parent_store_id=t.matrix_id and m.active
        and c.archived_at is null and c.full_name<>'Titular anonimizado',false) as available
    from private.network_customer_transfers t
    join public.customers c on c.id=t.source_customer_id and c.store_id=t.source_store_id and c.cpf=v_cpf
    join public.stores src on src.id=t.source_store_id join public.stores dst on dst.id=t.destination_store_id
    join public.stores m on m.id=t.matrix_id
    order by (t.status in ('awaiting_consent','consented')) desc,t.requested_at desc,t.id limit 20
  ) q);
end;
$$;
