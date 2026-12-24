CREATE OR REPLACE FUNCTION public.set_store_nfe_margin_default(p_store_id uuid, p_margin_bps integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid:=(select private.current_store_id());
  v_actor uuid:=(select auth.uid());
  v_previous integer;
begin
  if v_store is null or p_store_id is distinct from v_store or v_actor is null
    or not (select private.is_store_admin()) or not (select private.store_can('produtos_importar'))
    or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'unit administrator with product import access required' using errcode='42501';
  end if;
  if p_margin_bps not between 0 and 9999 then raise exception 'invalid NF-e margin' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('nfe-margin-default:'||v_store::text,0));
  select d.margin_bps into v_previous from private.store_nfe_margin_defaults d where d.store_id=v_store;
  if v_previous is not distinct from p_margin_bps then return true; end if;

  if p_margin_bps is null then
    delete from private.store_nfe_margin_defaults where store_id=v_store;
  else
    insert into private.store_nfe_margin_defaults(store_id,margin_bps)
    values(v_store,p_margin_bps)
    on conflict(store_id) do update set margin_bps=excluded.margin_bps;
  end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'import.nfe_default_margin_changed',
    jsonb_build_object('previous_margin_bps',v_previous,'margin_bps',p_margin_bps));
  return true;
end;
$$;
