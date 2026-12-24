CREATE OR REPLACE FUNCTION public.store_payout_receipt(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_receipt jsonb;
begin
  if v_store is null or v_actor is null or not (select private.store_can('repasses_ler')) then
    raise exception 'payout receipt access denied' using errcode='42501';
  end if;
  select to_jsonb(r) into v_receipt from private.store_payout_receipts(v_store,array[p_id]) r;
  if v_receipt is null then return null; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'payout.receipt_accessed',jsonb_build_object('payout_id',p_id));
  return v_receipt;
end;
$$;
