CREATE OR REPLACE FUNCTION public.finish_store_pix_change_notice(p_id uuid, p_channel text, p_claim uuid, p_outcome text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_outcome is null or p_outcome not in ('accepted','failed','unknown') then raise exception 'invalid notice outcome' using errcode='22023'; end if;
  update private.store_pix_change_notices set status=p_outcome,claim_id=null,claimed_at=null,
    accepted_at=case when p_outcome='accepted' then now() end
  where request_id=p_id and channel=p_channel and status='sending' and claim_id=p_claim;
  if not found then return false; end if;
  select store_id into v_store_id from private.store_pix_changes where id=p_id;
  insert into public.audit_events(store_id,event_type,details)
  values(v_store_id,'store.pix_change_notice_result',jsonb_build_object('request_id',p_id,'channel',p_channel,'outcome',p_outcome));
  return true;
end;
$$;
