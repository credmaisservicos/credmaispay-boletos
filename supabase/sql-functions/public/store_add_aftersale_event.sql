CREATE OR REPLACE FUNCTION public.store_add_aftersale_event(p_sale_id uuid, p_request_key uuid, p_kind text, p_scheduled_on date, p_notes text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid:=private.store_module_access('pos_venda_editar');
  v_id uuid;
  v_latest text;
begin
  select id into v_id from public.store_aftersale_events
    where store_id=v_store and sale_id=p_sale_id and request_key=p_request_key;
  if v_id is not null then return v_id; end if;

  perform 1 from public.sales where id=p_sale_id and store_id=v_store and private.crm_can_application(application_id) for update;
  if not found then raise exception 'sale access denied' using errcode='42501'; end if;
  if p_scheduled_on is not null and (not isfinite(p_scheduled_on) or p_scheduled_on<(now() at time zone 'America/Sao_Paulo')::date) then
    raise exception 'invalid scheduled date' using errcode='22023';
  end if;
  if p_kind in ('sent_to_lab','ready_for_pickup','picked_up') then
    select kind into v_latest from public.store_aftersale_events where store_id=v_store and sale_id=p_sale_id order by created_at desc,id desc limit 1;
    if (p_kind='ready_for_pickup' and v_latest is distinct from 'sent_to_lab')
      or (p_kind='picked_up' and v_latest is distinct from 'ready_for_pickup')
      or (p_kind='sent_to_lab' and v_latest in ('ready_for_pickup','picked_up')) then
      raise exception 'invalid optical order transition' using errcode='22023';
    end if;
  end if;
  insert into public.store_aftersale_events(store_id,sale_id,request_key,kind,scheduled_on,notes,created_by)
    values(v_store,p_sale_id,p_request_key,p_kind,p_scheduled_on,trim(p_notes),(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.store_aftersale_events where store_id=v_store and request_key=p_request_key and sale_id=p_sale_id;
  end if;
  if v_id is null then raise exception 'request key already used' using errcode='22023'; end if;
  return v_id;
end; $$;
