CREATE OR REPLACE FUNCTION public.finish_store_terms_change_notice(p_offer uuid, p_channel text, p_claim uuid, p_outcome text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_deadline date;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_outcome not in ('accepted','failed','unknown') then raise exception 'invalid delivery outcome' using errcode='22023'; end if;
  update private.store_terms_notice_deliveries n set status=p_outcome,claim_id=null,
    accepted_at=case when p_outcome='accepted' then now() end,next_attempt_at=now()+interval '5 minutes'
  from public.store_terms_offers o where o.id=n.offer_id and n.offer_id=p_offer and n.channel=p_channel and n.claim_id=p_claim
    and n.status='sending' returning o.store_id,n.deadline into v_store,v_deadline;
  if not found then return false; end if;
  insert into public.audit_events(store_id,event_type,details)
  values(v_store,'store.terms_change_notice',jsonb_build_object('offer_id',p_offer,'channel',p_channel,'outcome',p_outcome,'deadline',v_deadline));
  return true;
end;
$$;
