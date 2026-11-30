-- A payment that did not come from the app leaves the reconciliation queue and the health count, and stays logged.
reset role;
do $$
begin
  insert into public.provider_webhook_events(provider,event_id,charge_id,amount_cents,processed_at,outcome)
    values('asaas','qa:external:1','asaas:sandbox:pay_qa_external',37200,now(),'unknown_charge');
  if not exists (select 1 from private.reconciliation_items() x where x.kind='unknown_charge') then
    raise exception 'fixture did not reach the reconciliation queue';
  end if;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.mark_external_provider_payment('asaas','qa:external:1') is not true then raise exception 'payment was not marked'; end if;
  if public.mark_external_provider_payment('asaas','qa:external:1') then raise exception 'marking repeated'; end if;
  reset role;
  if exists (select 1 from private.reconciliation_items() x where x.kind='unknown_charge') then
    raise exception 'external payment is still in the reconciliation queue';
  end if;
  if (select outcome from public.provider_webhook_events where event_id='qa:external:1')<>'external_payment' then
    raise exception 'external payment was not kept for audit';
  end if;
  perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
  set local role authenticated;
  begin
    perform public.mark_external_provider_payment('asaas','qa:external:1');
    raise exception 'a browser role marked a payment';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;
