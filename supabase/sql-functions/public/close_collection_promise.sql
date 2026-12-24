CREATE OR REPLACE FUNCTION public.close_collection_promise(p_contact_id uuid, p_status text, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.collection_contacts; v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_status is null or p_status not in ('kept', 'cancelled') or length(coalesce(p_reason, '')) > 300
    or (p_status = 'cancelled' and length(trim(coalesce(p_reason, ''))) < 3) then
    raise exception 'invalid status or reason' using errcode = '22023';
  end if;
  select * into v_row from public.collection_contacts where id = p_contact_id for update;
  if not found then raise exception 'contact not found' using errcode = 'P0002'; end if;
  if v_row.promised_on is null or v_row.promise_status <> 'open' then raise exception 'no open promise' using errcode = '22023'; end if;
  update public.collection_contacts
  set promise_status = p_status, promise_closed_at = now(), promise_closed_by = (select auth.uid()),
      promise_close_reason = nullif(trim(coalesce(p_reason, '')), ''), broken_notified_at = coalesce(broken_notified_at, now())
  where id = v_row.id;
  select application_id into v_application_id from public.sales where id = v_row.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_row.store_id, v_application_id, (select auth.uid()), 'collection.promise_closed',
    jsonb_build_object('contact_id', v_row.id, 'status', p_status, 'promised_on', v_row.promised_on, 'reason', nullif(trim(coalesce(p_reason, '')), '')));
end $$;
