CREATE OR REPLACE FUNCTION public.operator_function_collection(p_page integer DEFAULT 1) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count bigint; v_page integer;
begin
  if not private.operator_function_can('collection_read') then raise exception 'collection access required' using errcode='42501'; end if;
  select count(*) into v_count from private.operator_function_overdue_sales;
  v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_count/25.0)::integer)));
  return jsonb_build_object('page',v_page,'count',v_count,'items',coalesce((select jsonb_agg(to_jsonb(s) order by s.first_overdue_on,s.id) from (
    select o.id,o.protocol,o.customer_name,o.store_name,o.first_overdue_on,o.overdue_count,o.overdue_cents,
      (select i.id from public.installments i where i.sale_id=o.id and i.store_id=o.store_id and i.status not in ('paid','cancelled')
        and i.agreement_id is null and i.due_on=o.first_overdue_on order by i.installment_number,i.id limit 1) as installment_id,
      (select max(c.created_at) from public.collection_contacts c where c.sale_id=o.id) as last_contact_at
    from private.operator_function_overdue_sales o order by o.first_overdue_on,o.id offset (v_page-1)::bigint*25 limit 25
  ) s),'[]'::jsonb));
end $$;
