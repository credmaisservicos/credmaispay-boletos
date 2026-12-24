CREATE OR REPLACE FUNCTION private.record_application_product_events() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_role text;
  v_seen_at timestamptz:=clock_timestamp();
begin
  if tg_op='UPDATE' and old.status='draft' and new.status='submitted' and new.submitted_at is not null
    and exists(select 1 from private.product_draft_deadlines d where d.application_id=new.id) then
    perform 1 from public.feature_flags f where f.key='metricas_de_uso' for share;
    begin
      perform private.resolve_product_draft_deadline(new.id,v_seen_at);
    exception when check_violation then
      -- Preserve the marker for the cron if the destination partition is temporarily missing.
      null;
    end;
  end if;
  if not private.credit_product_metrics_enabled(new.store_id) then return null; end if;
  if tg_op='UPDATE' and new.status='in_review' then
    if (select private.operator_can('credit')) then
      perform private.insert_credit_product_event('analysis.opened','operador',new.store_id,'operator');
    end if;
    return null;
  end if;
  v_role:=private.product_event_store_role(new.store_id);
  if v_role is null then return null; end if;
  if tg_op='INSERT' then
    perform 1 from public.feature_flags f where f.key='metricas_de_uso' for share;
    if not private.credit_product_metrics_enabled(new.store_id) then return null; end if;
    begin
      insert into private.product_events(event,panel,store_id,actor_role,properties)
      values('application.started','loja',new.store_id,v_role,'{}'::jsonb)
      returning occurred_at into v_seen_at;
      insert into private.product_draft_deadlines(application_id,store_id,due_at)
      values(new.id,new.store_id,v_seen_at+interval '24 hours');
    exception when check_violation then
      -- The draft still saves if its metric cannot be stored.
      return null;
    end;
  elsif new.submitted_at is not null then
    if old.status='draft' then perform private.insert_credit_product_event('application.submitted','loja',new.store_id,v_role); end if;
    perform private.insert_credit_product_event('analysis.queued','operador',new.store_id,v_role);
  end if;
  return null;
end;
$$;
