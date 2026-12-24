CREATE OR REPLACE FUNCTION public.reconcile_cancelled_agreement_charge(p_agreement_id uuid, p_charge_id text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_installment_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_charge_id is null or p_charge_id !~ '^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid Asaas charge' using errcode='22023';
  end if;
  perform private.lock_agreement_cancellation(p_agreement_id);
  select ai.id into v_installment_id from public.agreement_installments ai
  join public.asaas_operations o on o.target_reference='agreement_installment:'||ai.id::text and o.store_id=ai.store_id
  where ai.agreement_id=p_agreement_id and ai.status='open' and o.kind='charge'
    and o.environment=split_part(p_charge_id,':',2) and o.remote_id=split_part(p_charge_id,':',3)
    and o.state in ('creating','created','uncertain','closed')
  for update of ai;
  if not found then raise exception 'charge does not belong to an open agreement installment' using errcode='22023'; end if;

  update public.asaas_operations set state='closed',updated_at=now()
  where kind='charge' and environment=split_part(p_charge_id,':',2) and remote_id=split_part(p_charge_id,':',3)
    and target_reference='agreement_installment:'||v_installment_id::text and state in ('creating','created','uncertain');
  update public.agreement_installments set pix_charge_id=null,pix_copy_paste=null,pix_expires_at=null,boleto_url=null,digitable_line=null
  where id=v_installment_id and pix_charge_id=p_charge_id;
end;
$_$;
