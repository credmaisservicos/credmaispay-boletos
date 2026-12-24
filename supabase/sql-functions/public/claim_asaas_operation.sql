CREATE OR REPLACE FUNCTION public.claim_asaas_operation(p_store uuid, p_environment text, p_kind text, p_key text, p_reference text, p_hash text, p_amount bigint, p_billing text, p_external text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v public.asaas_operations;
  v_rejected public.asaas_operations;
  v_generation uuid;
  v_key text;
  v_external text;
  v_sale_id uuid;
  v_installment_id uuid;
  v_reference_kind text;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_environment||':'||p_kind||':'||p_reference,0));
  if p_kind='charge' and p_reference ~* '^(installment|agreement_installment|entry|payoff|bundle):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_reference_kind:=split_part(p_reference,':',1);
    if v_reference_kind='installment' then
      v_installment_id:=split_part(p_reference,':',2)::uuid;
      select s.id into v_sale_id from public.installments i join public.sales s on s.id=i.sale_id
        where i.id=v_installment_id for update of s;
    elsif v_reference_kind='agreement_installment' then
      v_installment_id:=split_part(p_reference,':',2)::uuid;
      select s.id into v_sale_id from public.agreement_installments ai
        join public.agreements a on a.id=ai.agreement_id join public.sales s on s.id=a.sale_id
        where ai.id=v_installment_id for update of s;
    else
      v_sale_id:=split_part(p_reference,':',2)::uuid;
      perform 1 from public.sales where id=v_sale_id for update;
    end if;
    if v_reference_kind='installment' and v_sale_id is not null and exists (
      select 1 from public.installments i where i.id=v_installment_id and (
        exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale_id and c.expires_at>now()
          and (c.kind='payoff' or (c.kind='bundle' and i.installment_number=any(c.bundle_numbers))))
        or exists(select 1 from public.sale_payoffs p where p.sale_id=v_sale_id and p.status='open' and p.charge_expires_at>now())
        or exists(select 1 from public.installment_bundles b where b.sale_id=v_sale_id and b.status='open'
          and b.charge_expires_at>now() and i.id=any(b.installment_ids))
      )
    ) then
      raise exception 'consolidated payment in progress' using errcode='55P03';
    end if;
    if v_sale_id is not null and exists(select 1 from public.sale_payment_creations c
      where c.sale_id=v_sale_id and c.expires_at>now()
        and (c.kind='payment_proof' or (c.kind='manual_writeoff'
          and (v_installment_id is null or c.installment_id=v_installment_id or c.installment_id is null)))) then
      if exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale_id and c.kind='manual_writeoff' and c.expires_at>now()) then
        raise exception 'manual payment write-off in progress' using errcode='55P03';
      end if;
      raise exception 'payment proof is under review' using errcode='55P03';
    end if;
    if v_sale_id is not null and exists(select 1 from public.customer_requests r
      where r.sale_id=v_sale_id and r.kind='comprovante' and r.status='open') then
      raise exception 'payment proof is under review' using errcode='55P03';
    end if;
  end if;
  select * into v from public.asaas_operations where environment=p_environment and kind=p_kind and target_reference=p_reference
    and state in ('creating','created','uncertain') for update;
  if found then
    if v.store_id<>p_store or v.request_hash<>p_hash or v.amount_cents<>p_amount or v.billing_type is distinct from p_billing then
      raise exception 'active operation differs; reconcile or cancel at Asaas first' using errcode='22023';
    end if;
    return to_jsonb(v)||jsonb_build_object('owner',false);
  end if;

  select id into v_generation from public.asaas_operations where environment=p_environment and kind=p_kind and target_reference=p_reference and state='closed' order by created_at desc,id desc limit 1;
  v_key:=p_key||case when v_generation is null then '' else ':'||v_generation::text end;
  v_external:=p_external||case when v_generation is null then '' else ':'||v_generation::text end;

  -- Reuse the latest definite rejection only for the exact same request. A changed payload gets a
  -- fresh operation key and external reference; uncertainty or a remote payment ID always blocks.
  select * into v_rejected from public.asaas_operations
    where environment=p_environment and kind=p_kind and target_reference=p_reference and state='rejected'
      and (operation_key=v_key or left(operation_key,length(v_key)+1)=v_key||':')
    order by created_at desc,id desc limit 1 for update;
  if found then
    if v_rejected.store_id<>p_store then raise exception 'operation belongs to another store' using errcode='22023'; end if;
    if v_rejected.remote_id is not null then raise exception 'rejected operation has remote payment; reconcile first' using errcode='22023'; end if;
    if v_rejected.request_hash=p_hash then
      if v_rejected.amount_cents<>p_amount or v_rejected.billing_type is distinct from p_billing then
        raise exception 'request hash does not match payment details' using errcode='22023';
      end if;
      update public.asaas_operations set state='creating',creator=gen_random_uuid(),updated_at=now()
        where id=v_rejected.id and state='rejected' and remote_id is null returning * into v;
      if not found then raise exception 'operation already claimed' using errcode='55P03'; end if;
      return to_jsonb(v)||jsonb_build_object('owner',true);
    end if;
    v_key:=v_key||':'||v_rejected.id::text;
    v_external:=v_external||':'||v_rejected.id::text;
  end if;

  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,external_reference)
  values(p_store,p_environment,p_kind,v_key,p_reference,p_hash,p_amount,p_billing,v_external)
  on conflict(environment,kind,operation_key) do nothing
  returning * into v;
  if not found then raise exception 'operation already claimed' using errcode='55P03'; end if;
  return to_jsonb(v)||jsonb_build_object('owner',true);
end
$_$;
