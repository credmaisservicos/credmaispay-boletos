CREATE OR REPLACE FUNCTION public.attach_recovered_asaas_transfer(p_operation uuid, p_transfer text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v public.asaas_operations;v_payout public.store_payouts;v_batch public.store_payout_batches;v_match text[];v_key text;begin
 if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501';end if;
 select * into v from public.asaas_operations where id=p_operation and kind='transfer' and state='created' for update;
 if not found or p_transfer is distinct from 'asaas:'||v.environment||':'||v.remote_id then raise exception 'unverified transfer' using errcode='22023';end if;
 v_match:=regexp_match(v.target_reference,'^repasse-lote-([0-9a-f-]{36})(-r[0-9]+)?$');
 if v_match is not null then
  select * into v_batch from public.store_payout_batches where id=v_match[1]::uuid for update;
  v_key:='repasse-lote-'||v_batch.id::text||case when v_batch.key_generation>0 then '-r'||v_batch.key_generation::text else '' end;
  if v_batch.id is null or v_batch.store_id<>v.store_id or v_batch.amount_cents<>v.amount_cents or v_key<>v.target_reference
    or v_batch.status not in ('processing','completed') or (v_batch.provider_transfer_id is not null and v_batch.provider_transfer_id<>p_transfer) then
    raise exception 'batch changed' using errcode='22023';end if;
  update public.store_payout_batches set provider_transfer_id=p_transfer where id=v_batch.id;
 else
  v_match:=regexp_match(v.target_reference,'^repasse-([0-9a-f-]{36})(-r[0-9]+)?$');
  if v_match is null then raise exception 'invalid payout reference' using errcode='22023';end if;
  select * into v_payout from public.store_payouts where id=v_match[1]::uuid for update;
  v_key:='repasse-'||v_payout.id::text||case when v_payout.key_generation>0 then '-r'||v_payout.key_generation::text else '' end;
  if v_payout.id is null or v_payout.store_id<>v.store_id or v_payout.amount_cents<>v.amount_cents or v_key<>v.target_reference
    or v_payout.status not in ('processing','completed') or (v_payout.provider_transfer_id is not null and v_payout.provider_transfer_id<>p_transfer) then
    raise exception 'payout changed' using errcode='22023';end if;
  update public.store_payouts set provider_transfer_id=p_transfer where id=v_payout.id;
 end if;
end$_$;
