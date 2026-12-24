CREATE OR REPLACE FUNCTION public.store_repurchase_list() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_repurchase_unit();
begin
  return coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('contacted_at',r.contacted_at,
    'whatsapp_invite_available',private.repurchase_verified_whatsapp(v_store,c.customer_id) is not null)
    order by c.paid::numeric/c.total desc,c.last_sale_at desc,c.customer_id)
    from public.store_repurchase_candidates() c
    join public.customers p on p.id=c.customer_id and p.store_id=v_store and p.archived_at is null
    left join private.store_repurchase_contacts r on r.store_id=v_store and r.customer_id=c.customer_id),'[]'::jsonb);
end $$;
