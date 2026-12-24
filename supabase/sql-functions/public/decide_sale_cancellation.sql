CREATE OR REPLACE FUNCTION public.decide_sale_cancellation(p_id uuid, p_approve boolean, p_note text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_request public.sale_cancellation_requests;
  v_application uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_request from public.sale_cancellation_requests where id = p_id for update;
  if not found or v_request.status <> 'pending' then raise exception 'request not pending' using errcode = '22023'; end if;
  if p_approve then
    perform public.cancel_sale(v_request.sale_id, left((case when v_request.kind = 'devolucao' then 'Devolução' else 'Cancelamento' end) || ' pedido pela loja: ' || v_request.reason, 300));
  end if;
  update public.sale_cancellation_requests
  set status = case when p_approve then 'approved' else 'rejected' end, decided_by = (select auth.uid()), decided_at = now(),
      decision_note = nullif(left(trim(coalesce(p_note, '')), 500), '')
  where id = p_id;
  select application_id into v_application from public.sales where id = v_request.sale_id;
  perform private.notify_store(v_request.store_id, 'sale.cancellation_decided', '/loja/solicitacoes/' || v_application, v_application,
    jsonb_build_object('approved', p_approve, 'kind', v_request.kind));
end; $$;
