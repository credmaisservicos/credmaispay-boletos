CREATE OR REPLACE FUNCTION public.store_update_retail_aftersale_case(p_case_id uuid, p_request_key uuid, p_status text, p_notes text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_module_access('pos_venda_editar'); v_event_id uuid; v_current text; v_notes text:=trim(coalesce(p_notes,''));
  v_fingerprint text; v_existing_fingerprint text;
begin
  if p_request_key is null or p_status is null or p_status not in ('open','reviewing','awaiting_customer','in_progress','resolved','rejected','cancelled')
    or length(v_notes) not between 3 and 1000 then raise exception 'invalid aftersale update' using errcode='22023'; end if;
  v_fingerprint:=encode(extensions.digest(convert_to(jsonb_build_object('case_id',p_case_id,'status',p_status,'notes',v_notes)::text,'UTF8'),'sha256'),'hex');
  select id,request_fingerprint into v_event_id,v_existing_fingerprint from public.store_retail_aftersale_events where store_id=v_store and request_key=p_request_key;
  if v_event_id is not null then
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale update payload changed' using errcode='P2001'; end if;
    return v_event_id;
  end if;
  select status into v_current from public.store_retail_aftersale_cases where id=p_case_id and store_id=v_store for update;
  if not found then raise exception 'aftersale case unavailable' using errcode='42501'; end if;
  select id,request_fingerprint into v_event_id,v_existing_fingerprint from public.store_retail_aftersale_events where store_id=v_store and request_key=p_request_key;
  if v_event_id is not null then
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale update payload changed' using errcode='P2001'; end if;
    return v_event_id;
  end if;
  if not (
    (v_current='open' and p_status in ('reviewing','in_progress','cancelled'))
    or (v_current='reviewing' and p_status in ('awaiting_customer','in_progress','resolved','rejected','cancelled'))
    or (v_current='awaiting_customer' and p_status in ('reviewing','in_progress','cancelled'))
    or (v_current='in_progress' and p_status in ('awaiting_customer','resolved','rejected'))
  ) then raise exception 'invalid aftersale transition' using errcode='22023'; end if;
  update public.store_retail_aftersale_cases set status=p_status,updated_at=now() where id=p_case_id and store_id=v_store;
  insert into public.store_retail_aftersale_events(store_id,case_id,request_key,request_fingerprint,event_type,status,notes,created_by)
    values(v_store,p_case_id,p_request_key,v_fingerprint,'status_changed',p_status,v_notes,(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_event_id;
  if v_event_id is null then
    select id,request_fingerprint into v_event_id,v_existing_fingerprint from public.store_retail_aftersale_events where store_id=v_store and request_key=p_request_key;
    if not found then raise exception 'aftersale update retry could not be reconciled' using errcode='40001'; end if;
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale update payload changed' using errcode='P2001'; end if;
  end if;
  return v_event_id;
end; $$;
