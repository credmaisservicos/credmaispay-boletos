CREATE OR REPLACE FUNCTION public.change_collection_promise(p_id uuid, p_reopen boolean, p_due_on date, p_previous_due_on date, p_previous_status text, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.collection_contacts; v_app uuid; v_sale_status text;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode = '42501'; end if;
  if p_reopen is null or p_due_on is null or p_due_on > (now() at time zone 'America/Sao_Paulo')::date + 365
    or p_due_on < (now() at time zone 'America/Sao_Paulo')::date - 365
    or length(trim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'invalid promise' using errcode = '22023'; end if;
  select * into v_row from public.collection_contacts where id = p_id for update;
  if not found or v_row.promised_on is null or v_row.promised_on is distinct from p_previous_due_on
    or v_row.promise_status is distinct from p_previous_status or (p_reopen and v_row.promise_status = 'open')
    or (not p_reopen and v_row.promise_status <> 'open')
    or (not p_reopen and p_due_on = v_row.promised_on) then raise exception 'promise changed or incompatible state' using errcode = '22023'; end if;
  select application_id, status into v_app, v_sale_status from public.sales where id = v_row.sale_id and store_id = v_row.store_id for update;
  if v_sale_status is distinct from 'active' then raise exception 'sale not active' using errcode = '22023'; end if;
  update public.collection_contacts set promised_on = p_due_on, promise_status = 'open', promise_closed_at = null,
    promise_closed_by = null, promise_close_reason = null, broken_notified_at = null where id = p_id;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values(v_row.store_id, v_app, (select auth.uid()), case when p_reopen then 'collection.promise_reopened' else 'collection.promise_changed' end,
    jsonb_build_object('contact_id', p_id, 'previous', to_jsonb(v_row), 'due_on', p_due_on, 'reason', trim(p_reason)));
end $$;
