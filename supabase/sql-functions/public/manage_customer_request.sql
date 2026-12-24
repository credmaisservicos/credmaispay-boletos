CREATE OR REPLACE FUNCTION public.manage_customer_request(p_id uuid, p_action text, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare r public.customer_requests;
begin
  if not(select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_action is null or p_action not in('close','reopen') or length(trim(coalesce(p_reason,''))) not between 3 and 300 then raise exception 'invalid reason' using errcode='22023'; end if;
  select * into r from public.customer_requests where id=p_id for update;
  if not found or (p_action='close' and r.status not in('open','answered')) or (p_action='reopen' and r.status not in('closed','cancelled')) then raise exception 'invalid state' using errcode='22023'; end if;
  insert into public.customer_request_events(request_id,actor_kind,actor_id,event_type,body) values(r.id,'operator',(select auth.uid()),'message',trim(p_reason));
  update public.customer_requests set status=case when p_action='close' then 'closed' else 'open' end where id=r.id;
  insert into public.audit_events(store_id,actor_id,event_type,details) values(r.store_id,(select auth.uid()),'customer_request.'||p_action,jsonb_build_object('request_id',r.id,'reason',trim(p_reason)));
end $$;
