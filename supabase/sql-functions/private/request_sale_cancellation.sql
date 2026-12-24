CREATE OR REPLACE FUNCTION private.request_sale_cancellation(p_sale_id uuid, p_kind text, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_sale public.sales;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id and store_id = v_store;
  if not found or v_sale.status <> 'active' then raise exception 'sale not available' using errcode = '22023'; end if;
  if not (select private.store_sees_all()) and not exists (select 1 from public.applications a where a.id = v_sale.application_id and a.created_by = (select auth.uid())) then
    raise exception 'sale not available' using errcode = '42501';
  end if;
  if p_kind not in ('cancelamento', 'devolucao') or length(trim(coalesce(p_reason, ''))) not between 5 and 280 then
    raise exception 'invalid request' using errcode = '22023';
  end if;
  insert into public.sale_cancellation_requests (store_id, sale_id, kind, reason, requested_by)
  values (v_store, p_sale_id, p_kind, trim(p_reason), (select auth.uid()));
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, v_sale.application_id, (select auth.uid()), 'sale.cancellation_requested', jsonb_build_object('sale_id', p_sale_id, 'kind', p_kind));
  perform private.notify_operators(v_store, 'sale.cancellation_requested', '/operador/cancelamentos', v_sale.application_id,
    jsonb_build_object('kind', p_kind));
end; $$;
