CREATE OR REPLACE FUNCTION public.withdraw_sale_cancellation_request(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_request public.sale_cancellation_requests;
  v_application uuid;
begin
  if not (select private.store_can('vendas_cancelar')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  select * into v_request from public.sale_cancellation_requests where id = p_id and store_id = v_store for update;
  if not found or v_request.status <> 'pending' then raise exception 'request not pending' using errcode = '22023'; end if;
  if v_request.requested_by <> (select auth.uid()) and not (select private.is_store_admin()) then
    raise exception 'request not available' using errcode = '42501';
  end if;
  update public.sale_cancellation_requests
  set status = 'withdrawn', decided_by = (select auth.uid()), decided_at = now()
  where id = p_id;
  select application_id into v_application from public.sales where id = v_request.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, v_application, (select auth.uid()), 'sale.cancellation_withdrawn', jsonb_build_object('sale_id', v_request.sale_id, 'request_id', p_id, 'kind', v_request.kind));
end; $$;
