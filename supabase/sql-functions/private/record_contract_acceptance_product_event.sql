CREATE OR REPLACE FUNCTION private.record_contract_acceptance_product_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_approved timestamptz; v_role text; v_panel text:='cliente';
begin
  if not private.credit_product_metrics_enabled(new.store_id) then return null; end if;
  if new.accepted_channel='counter_verified' then
    v_role:=private.product_event_store_role(new.store_id);
    if v_role is not null then v_panel:='loja'; end if;
  elsif new.accepted_channel in ('portal_link','customer_session') then
    v_role:='customer';
  end if;
  select d.created_at into v_approved from public.sales s
  join public.application_decisions d on d.application_id=s.application_id and d.store_id=s.store_id
  where s.id=new.sale_id and s.store_id=new.store_id and d.action='approved' and d.created_at<=s.created_at
  order by d.created_at desc,d.id limit 1;
  perform private.insert_credit_product_event('contract.accepted',v_panel,new.store_id,coalesce(v_role,'system'),
    jsonb_strip_nulls(jsonb_build_object('channel',new.accepted_channel,'duration_minutes',private.product_event_duration(v_approved,new.accepted_at))));
  return null;
end;
$$;
