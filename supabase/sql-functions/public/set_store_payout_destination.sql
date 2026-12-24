CREATE OR REPLACE FUNCTION public.set_store_payout_destination(p_store_id uuid, p_method text, p_destination text, p_pix_key_type text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store public.stores;
begin
  if not (select private.operator_can('admin')) then raise exception 'administrator required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select * into strict v_store from public.stores where id=p_store_id for update;
  if v_store.parent_store_id is not null then raise exception 'branch payout is inherited from its parent store' using errcode='22023'; end if;
  if v_store.payout_destination is not null then
    if (v_store.payout_method,v_store.payout_destination,v_store.payout_pix_key_type) is not distinct from
      (p_method,btrim(p_destination),p_pix_key_type) then return; end if;
    raise exception 'request a new Pix destination in the store panel' using errcode='P0D03';
  end if;
  perform private.set_initial_store_payout_destination(p_store_id,p_method,p_destination,p_pix_key_type);
end;
$$;
