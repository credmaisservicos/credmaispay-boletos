CREATE OR REPLACE FUNCTION public.store_repurchase_invitation(p_customer_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_repurchase_unit(); v_phone text;
begin
  if public.store_access_terms_required() or not exists(select 1 from public.store_repurchase_candidates() c where c.customer_id=p_customer_id) then
    return null;
  end if;
  v_phone:=private.repurchase_verified_whatsapp(v_store,p_customer_id);
  if v_phone is null then return null; end if;
  return (select jsonb_build_object('phone',v_phone,'store_name',s.name) from public.stores s where s.id=v_store);
end $$;
