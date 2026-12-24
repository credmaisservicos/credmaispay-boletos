CREATE OR REPLACE FUNCTION public.case_followup_decide(p_request_id uuid, p_outcome text, p_reason text, p_expected_total bigint, p_public_message text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare q public.customer_renegotiation_requests; v_balance bigint; v_store uuid; v_app uuid; d public.case_followup_decisions;
begin
 if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501';end if;
 if p_outcome is null or p_outcome not in('proceed','revise','declined') or p_reason is null or length(trim(p_reason)) not between 3 and 1000 or p_public_message is null or length(trim(p_public_message)) not between 3 and 500 then return 'invalid';end if;
 select * into q from public.customer_renegotiation_requests where request_id=p_request_id for update;
 if not found then return 'invalid';end if;
 select * into d from public.case_followup_decisions where request_id=p_request_id;
 if found then
  if d.outcome=p_outcome and d.reason=trim(p_reason) and d.public_message=trim(p_public_message) then return 'ok';end if;
  return 'already_decided';
 end if;
 perform 1 from public.customer_requests where id=p_request_id and status in('open','answered') for update;
 if not found then return 'closed';end if;
 select store_id,application_id into v_store,v_app from public.sales where id=q.sale_id and status='active' for update;
 if not found then return 'inactive';end if;
 v_balance:=private.case_followup_balance(q.sale_id);
 if p_expected_total is distinct from v_balance then return 'changed';end if;
 if p_outcome='proceed' and (v_balance<>q.total_cents or v_balance<1) then return 'changed';end if;
 insert into public.case_followup_decisions(request_id,outcome,reason,public_message,balance_cents,created_by) values(p_request_id,p_outcome,trim(p_reason),trim(p_public_message),v_balance,auth.uid());
 insert into public.audit_events(store_id,application_id,actor_id,event_type,details) values(v_store,v_app,auth.uid(),'case.renegotiation_decided',jsonb_build_object('request_id',p_request_id,'outcome',p_outcome,'balance_cents',v_balance));
 return 'ok';
end $$;
