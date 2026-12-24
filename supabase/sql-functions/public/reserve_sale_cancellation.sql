CREATE OR REPLACE FUNCTION public.reserve_sale_cancellation(p_sale_id uuid, p_request_id uuid DEFAULT NULL::uuid) RETURNS timestamp with time zone
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_sale public.sales;
  v_request public.sale_cancellation_requests;
  v_now timestamptz := now();
begin
  if (coalesce((select auth.role()), '') <> 'service_role' and not private.operator_can('finance')) then
    raise exception 'operator finance access required' using errcode = '42501';
  end if;
  if p_request_id is not null then
    select * into v_request from public.sale_cancellation_requests where id = p_request_id for update;
    if not found or v_request.sale_id <> p_sale_id or v_request.status <> 'pending' then
      raise exception 'cancellation request is not pending' using errcode = '22023';
    end if;
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.status <> 'active' then raise exception 'sale is not active' using errcode = '22023'; end if;
  if private.sale_cancel_blocker(p_sale_id) is not null then
    raise exception 'sale_not_cancellable:%', private.sale_cancel_blocker(p_sale_id) using errcode = '22023';
  end if;
  if exists (select 1 from public.sale_payment_creations c where c.sale_id = p_sale_id and c.expires_at > v_now) then
    raise exception 'sale_payment_creation_in_progress' using errcode = '55P03';
  end if;
  if v_sale.cancellation_pending_at is not null and v_sale.cancellation_pending_at > v_now - interval '10 minutes' then
    raise exception 'sale cancellation already in progress' using errcode = '55P03';
  end if;
  update public.sales set cancellation_pending_at = v_now where id = p_sale_id;
  return v_now;
end;
$$;
