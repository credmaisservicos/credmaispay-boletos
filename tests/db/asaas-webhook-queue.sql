do $$
declare v_first uuid; v_other uuid; v_retry uuid; v_next uuid;
begin
  if has_function_privilege('anon','public.enqueue_asaas_webhook(text,text,text,text,text)','EXECUTE')
    or has_function_privilege('authenticated','public.claim_asaas_webhooks(text,integer)','EXECUTE')
    or has_table_privilege('service_role','private.asaas_webhook_queue','SELECT') then
    raise exception 'unexpected access to the webhook queue';
  end if;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.enqueue_asaas_webhook('sandbox','sandbox:z','PAYMENT_RECEIVED','pay_first')<>'queued'
    or public.enqueue_asaas_webhook('sandbox','sandbox:a','PAYMENT_REFUNDED','pay_first')<>'queued'
    or public.enqueue_asaas_webhook('sandbox','sandbox:k','TRANSFER_DONE','transfer_other')<>'queued'
    or public.enqueue_asaas_webhook('production','production:z','PAYMENT_RECEIVED','pay_first')<>'queued'
    or public.enqueue_asaas_webhook('sandbox','sandbox:z','PAYMENT_RECEIVED','pay_first')<>'queued' then
    raise exception 'could not store signed event identifiers';
  end if;
  if public.enqueue_asaas_webhook('sandbox','sandbox:z','TRANSFER_DONE','transfer_other')<>'event_mismatch_review' then
    raise exception 'conflicting duplicate changed the original';
  end if;
  if not exists(select from public.asaas_webhook_log e where e.event_id='sandbox:z' and e.remote_id='pay_first' and e.queued_at is not null) then
    raise exception 'original event details were lost';
  end if;
  with first_claim as materialized (select * from public.claim_asaas_webhooks('sandbox'))
  select (select c.lease_id from first_claim c where c.event_id='sandbox:z'),
    (select c.lease_id from first_claim c where c.event_id='sandbox:k') into v_first,v_other;
  if v_first is null or v_other is null or exists(select from public.claim_asaas_webhooks('sandbox')) then
    raise exception 'another claim acquired the same head or overtook the first payment';
  end if;
  if not public.finish_asaas_webhook('sandbox:k',v_other,'completed')
    or not public.finish_asaas_webhook('sandbox:z',v_first,null) then raise exception 'could not finish or reschedule'; end if;
  if exists(select from public.claim_asaas_webhooks('sandbox')) then raise exception 'a delayed head did not block its own next event'; end if;
  reset role;
  update private.asaas_webhook_queue set next_attempt_at=clock_timestamp()-interval '1 second' where event_id='sandbox:z';
  set local role service_role;
  select c.lease_id into v_retry from public.claim_asaas_webhooks('sandbox') c where c.event_id='sandbox:z';
  if v_retry is null or public.finish_asaas_webhook('sandbox:z',v_first,'completed')
    or not public.finish_asaas_webhook('sandbox:z',v_retry,'installment_paid') then raise exception 'retry ownership failed'; end if;
  if public.enqueue_asaas_webhook('sandbox','sandbox:z','PAYMENT_RECEIVED','pay_first')<>'duplicate' then
    raise exception 'a processed event entered the queue twice';
  end if;
  select c.lease_id into v_next from public.claim_asaas_webhooks('sandbox') c where c.event_id='sandbox:a';
  if v_next is null then raise exception 'the next event did not become eligible after completing the first'; end if;
  reset role;
  update private.asaas_webhook_queue set lease_until=clock_timestamp()-interval '1 second' where event_id='sandbox:a';
  set local role service_role;
  select c.lease_id into v_retry from public.claim_asaas_webhooks('sandbox') c where c.event_id='sandbox:a';
  if v_retry is null or v_retry=v_next or public.finish_asaas_webhook('sandbox:a',v_next,'completed') then
    raise exception 'the lease does not protect against stale processors';
  end if;
  reset role;
end;
$$;
