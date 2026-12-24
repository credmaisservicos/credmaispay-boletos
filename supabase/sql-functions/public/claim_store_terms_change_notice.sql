CREATE OR REPLACE FUNCTION public.claim_store_terms_change_notice(p_claim uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_today date:=(now() at time zone 'America/Sao_Paulo')::date; v_claimed jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' or p_claim is null then
    raise exception 'service role required' using errcode='42501';
  end if;
  update private.store_terms_notice_deliveries
    set status='unknown',claim_id=null where status='sending' and next_attempt_at<=now();
  with next as (
      select n.offer_id,n.channel from private.store_terms_notice_deliveries n
      join public.store_terms_offers o on o.id=n.offer_id
      join public.store_terms_pilot p on p.store_id=o.store_id and p.enabled
      join public.stores s on s.id=o.store_id and s.active
      where n.status in ('pending','failed') and n.next_attempt_at<=now() and n.deadline>=v_today
        and n.recipient = case n.channel when 'email' then lower(btrim(s.responsible_email))
          else regexp_replace(s.responsible_phone,'[^0-9]','','g') end
      order by n.deadline,n.next_attempt_at,n.offer_id,n.channel
      limit 1 for update of n skip locked
    ), claimed as (
      update private.store_terms_notice_deliveries n set status='sending',claim_id=p_claim,next_attempt_at=now()+interval '5 minutes'
      from next where (n.offer_id,n.channel)=(next.offer_id,next.channel)
      returning n.*
    )
    select jsonb_build_object('offer_id',offer_id,'channel',channel,'recipient',recipient,'context',message_context)
    into v_claimed from claimed;
  return v_claimed;
end;
$$;
