CREATE OR REPLACE FUNCTION public.case_followup_record(p_event_id uuid, p_request_key uuid, p_status text, p_notes text, p_public_message text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_app uuid; v_existing public.case_followup_updates;
begin
 if not (select private.is_operator()) then raise exception 'operator required' using errcode='42501';end if;
 if p_request_key is null or p_status is null or p_status not in('in_review','resolved') or p_notes is null or length(trim(p_notes)) not between 3 and 1000 or (p_public_message is not null and length(trim(p_public_message)) not between 1 and 500) then return 'invalid';end if;
 select e.store_id,s.application_id into v_store,v_app from public.store_aftersale_events e join public.sales s on s.id=e.sale_id where e.id=p_event_id for update of e;
 if not found then return 'invalid';end if;
 select * into v_existing from public.case_followup_updates where request_key=p_request_key;
 if found then
  if v_existing.event_id=p_event_id and v_existing.status=p_status and v_existing.notes=trim(p_notes) and v_existing.public_message is not distinct from p_public_message then return 'ok';end if;
  return 'duplicate';
 end if;
 insert into public.case_followup_updates(event_id,request_key,status,notes,public_message,created_by) values(p_event_id,p_request_key,p_status,trim(p_notes),p_public_message,auth.uid());
 insert into public.audit_events(store_id,application_id,actor_id,event_type,details) values(v_store,v_app,auth.uid(),'case.aftersale_updated',jsonb_build_object('event_id',p_event_id,'status',p_status,'public_message',p_public_message is not null));
 return 'ok';
end $$;
