CREATE OR REPLACE FUNCTION public.reserve_manual_writeoff_for_confirmation(p_kind text, p_id uuid, p_paid_on date, p_received_cents bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_result jsonb;
  v_charge_ids jsonb;
  v_authorizations jsonb;
  v_expected_authorizations integer;
  v_found_authorizations integer;
  v_sale_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;

  if p_kind='entry' then
    -- The entry writer uses this sale lock while a provider request has no remote ID yet.
    perform 1 from public.sales where id=p_id for update;
    if exists(select 1 from public.asaas_operations o
      where o.kind='charge' and o.state in ('creating','uncertain')
        and o.remote_id is null and o.target_reference='entry:'||p_id::text) then
      return jsonb_build_object('busy',true);
    end if;
  end if;

  v_result:=private.reserve_manual_payment_writeoff_unchecked(p_kind,p_id,p_paid_on,p_received_cents);
  if p_kind='entry' and v_result ? 'reservation_id' then
    -- Include provider-created entry charges that were not attached before a timeout or retry.
    select coalesce(jsonb_agg(charge_id),'[]'::jsonb) into v_charge_ids from (
      select jsonb_array_elements_text(coalesce(v_result->'charge_ids','[]'::jsonb)) as charge_id
      union
      select 'asaas:'||o.environment||':'||o.remote_id
      from public.asaas_operations o
      where o.kind='charge' and o.state in ('creating','created','uncertain')
        and o.remote_id is not null and o.target_reference='entry:'||p_id::text
    ) charges;
    v_result:=jsonb_set(v_result,'{charge_ids}',v_charge_ids,true);
  end if;

  if v_result ? 'reservation_id' then
    select sale_id into v_sale_id
    from public.sale_payment_creations
    where reservation_id=(v_result->>'reservation_id')::uuid and kind='manual_writeoff';
    if not found then raise exception 'write-off reservation disappeared' using errcode='22023'; end if;

    v_expected_authorizations:=jsonb_array_length(coalesce(v_result->'authorizations','[]'::jsonb));
    select count(*)::integer,
      coalesce(jsonb_agg(item.value||jsonb_build_object('environment',a.environment) order by a.id),'[]'::jsonb)
      into v_found_authorizations,v_authorizations
    from jsonb_array_elements(coalesce(v_result->'authorizations','[]'::jsonb)) item(value)
    join public.pix_automatic_authorizations a
      on a.id::text=item.value->>'id'
      and a.remote_id=item.value->>'remote_id'
      and a.sale_id=v_sale_id;
    if v_found_authorizations<>v_expected_authorizations then
      raise exception 'write-off authorization changed during reservation' using errcode='22023';
    end if;
    v_result:=jsonb_set(v_result,'{authorizations}',v_authorizations,true);
  end if;
  return v_result;
end;
$$;
