CREATE OR REPLACE FUNCTION public.set_store_commission_in_price(p_store_id uuid, p_enabled boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.require_settings_confirmation();
  if p_enabled is null or not exists (select 1 from public.stores s where s.id = p_store_id) then
    raise exception 'invalid store' using errcode = '22023';
  end if;
  if p_enabled then
    insert into private.store_commission_price_eligibility (store_id) values (p_store_id) on conflict do nothing;
  else
    delete from private.store_commission_price_eligibility where store_id = p_store_id;
  end if;
  if found then
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (p_store_id, (select auth.uid()), 'store.commission_in_price', jsonb_build_object('enabled', p_enabled));
  end if;
end;
$$;
