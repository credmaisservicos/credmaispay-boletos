CREATE OR REPLACE FUNCTION public.store_agenda_contact(p_kind text, p_id uuid, p_version text, p_request_key uuid, p_result text, p_next_on date) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v jsonb;v_store uuid:=private.store_module_access('agenda_editar');v_saved public.store_agenda_contacts;v_id uuid;v_event public.store_aftersale_events;
begin
 if p_request_key is null or p_result is null or length(trim(p_result)) not between 3 and 500
 or (p_next_on is not null and (not isfinite(p_next_on) or p_next_on<(now() at time zone 'America/Sao_Paulo')::date or p_next_on>'2099-12-31'))
 then raise exception 'invalid contact' using errcode='22023';end if;
 -- Serialize native source changes before comparing the rendered version.
 if p_kind in('quotation_contact','quotation_expiry') then perform 1 from public.store_quotations where id=p_id and store_id=v_store for update;
 elsif p_kind='interest' then perform 1 from public.customer_purchase_interests where id=p_id and store_id=v_store for update;
 elsif p_kind='aftersale' then
  perform 1 from public.sales s join public.store_aftersale_events e on e.sale_id=s.id where e.id=p_id and s.store_id=v_store for update of s;
  -- The operator's follow-up RPC locks this event; serialize its resolution too.
  perform 1 from public.store_aftersale_events where id=p_id and store_id=v_store for update;
 end if;
 v:=private.store_agenda_context(p_kind,p_id);
 select * into v_saved from public.store_agenda_contacts where store_id=v_store and request_key=p_request_key;
 if found then
  if v_saved.source_kind<>p_kind or v_saved.source_id<>p_id or v_saved.actor_id<>(select auth.uid()) or v_saved.result<>trim(p_result) or v_saved.next_on is distinct from p_next_on then raise exception 'request reused' using errcode='22023';end if;
  return v_saved.id;
 end if;
 if not (v->>'open')::boolean then raise exception 'source closed' using errcode='55000';end if;
 if p_version is null or p_version is distinct from v->>'version' then raise exception 'source changed' using errcode='40001';end if;
 if p_kind='quotation_expiry' and p_next_on is null then raise exception 'validity required' using errcode='22023';end if;
 if p_kind='quotation_contact' then update public.store_quotations set next_contact_on=p_next_on,updated_at=clock_timestamp() where id=p_id;
 elsif p_kind='quotation_expiry' then update public.store_quotations set valid_until=p_next_on,updated_at=clock_timestamp() where id=p_id;
 elsif p_kind='interest' then update public.customer_purchase_interests set next_contact_on=p_next_on,stage='contacted',updated_at=clock_timestamp() where id=p_id;
 else
  select * into v_event from public.store_aftersale_events where id=p_id;
  perform public.store_add_aftersale_event(v_event.sale_id,p_request_key,
   case when v_event.kind='delivery_scheduled' and p_next_on is not null then 'delivery_scheduled' else 'in_review' end,p_next_on,trim(p_result));
 end if;
 insert into public.store_agenda_contacts(store_id,source_kind,source_id,sale_id,actor_id,request_key,result,previous_on,next_on)
 values(v_store,p_kind,p_id,(v->>'sale_id')::uuid,(select auth.uid()),p_request_key,trim(p_result),(v->>'due_on')::date,p_next_on) returning id into v_id;
 return v_id;
end$$;
