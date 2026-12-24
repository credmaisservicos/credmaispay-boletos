CREATE OR REPLACE FUNCTION public.store_interests_list() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_module_access('agenda_ler');
begin
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select i.id,i.store_id,i.contact_name,i.contact_phone,i.contact_shared_at,i.description,i.amount_cents,i.entry_cents,i.installment_count,i.payment_frequency,i.stage,i.created_at,
      c.id as customer_id,coalesce(c.full_name,'Cliente ainda sem cadastro nesta loja') as customer_name
    from public.customer_purchase_interests i left join public.customers c on c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null where i.store_id=v_store and (private.store_sees_all() or (c.id is not null and private.crm_can_customer(c.id))) order by i.created_at desc limit 200
  ) x),'[]'::jsonb);
end; $$;
