CREATE OR REPLACE FUNCTION public.operator_customer_duplicate_review(p_ticket_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('reason',r.reason,'customers',jsonb_build_array(
    jsonb_build_object('full_name',a.full_name,'cpf',a.cpf,'archived',a.archived_at is not null),
    jsonb_build_object('full_name',b.full_name,'cpf',b.cpf,'archived',b.archived_at is not null)))
  from private.customer_duplicate_review_requests r
  join public.customers a on a.id=r.customer_a and a.store_id=r.store_id and a.full_name<>'Titular anonimizado'
  join public.customers b on b.id=r.customer_b and b.store_id=r.store_id and b.full_name<>'Titular anonimizado'
  where r.ticket_id=p_ticket_id and (select private.operator_can('credit'));
$$;
