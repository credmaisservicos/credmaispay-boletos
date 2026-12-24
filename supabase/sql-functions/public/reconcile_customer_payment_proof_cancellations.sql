CREATE OR REPLACE FUNCTION public.reconcile_customer_payment_proof_cancellations(p_reservation_id uuid, p_charge_ids text[], p_authorization_ids uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_claim public.sale_payment_creations;
  v_targets text[];
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_charge_ids is null or p_authorization_ids is null
    or cardinality(p_charge_ids) > 120 or array_position(p_charge_ids, null) is not null
    or array_position(p_authorization_ids, null) is not null
    or exists(select 1 from unnest(p_charge_ids) id where id !~ '^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$') then
    raise exception 'invalid cancellation set' using errcode = '22023';
  end if;

  select * into v_claim from public.sale_payment_creations
  where reservation_id = p_reservation_id and kind = 'payment_proof' and expires_at > now()
  for update;
  if not found then raise exception 'payment proof reservation expired' using errcode = '22023'; end if;
  if not coalesce(v_claim.proof_charge_ids, '[]'::jsonb) @> to_jsonb(p_charge_ids)
    or exists(select 1 from unnest(p_authorization_ids) id
      where not exists(select 1 from jsonb_array_elements(coalesce(v_claim.proof_authorizations, '[]'::jsonb)) item(value)
        where item.value->>'id' = id::text)) then
    raise exception 'cancellation set differs from reservation' using errcode = '22023';
  end if;
  perform 1 from public.sales where id = v_claim.sale_id for update;
  if not found then raise exception 'sale unavailable' using errcode = '22023'; end if;

  select array_agg(target_reference) into v_targets from (
    select 'entry:' || v_claim.sale_id::text as target_reference
    union select 'installment:' || i.id::text from public.installments i where i.sale_id = v_claim.sale_id
    union select 'agreement_installment:' || ai.id::text from public.agreement_installments ai
      join public.agreements a on a.id = ai.agreement_id where a.sale_id = v_claim.sale_id
    union select 'bundle:' || v_claim.sale_id::text
    union select 'payoff:' || v_claim.sale_id::text
  ) refs;

  update public.asaas_operations o set state = 'closed', updated_at = now()
  where o.kind = 'charge' and o.state in ('creating', 'created', 'uncertain') and o.remote_id is not null
    and o.target_reference = any(v_targets)
    and ('asaas:' || o.environment || ':' || o.remote_id) = any(p_charge_ids);

  update public.sales set entry_charge_id = null, entry_pix_copy_paste = null, entry_charge_expires_at = now()
  where id = v_claim.sale_id and entry_status = 'pending' and entry_charge_id = any(p_charge_ids);
  update public.installments set provider_charge_id = null, pix_copy_paste = null, pix_expires_at = now(),
    boleto_url = null, digitable_line = null
  where sale_id = v_claim.sale_id and status not in ('paid', 'cancelled') and provider_charge_id = any(p_charge_ids);
  update public.agreement_installments ai set pix_charge_id = null, pix_copy_paste = null, pix_expires_at = now(),
    boleto_url = null, digitable_line = null
  from public.agreements a
  where ai.agreement_id = a.id and a.sale_id = v_claim.sale_id and ai.status = 'open' and ai.pix_charge_id = any(p_charge_ids);
  update public.installment_bundles set status = 'replaced', charge_expires_at = now()
  where sale_id = v_claim.sale_id and status = 'open' and charge_id = any(p_charge_ids);
  update public.sale_payoffs set status = 'replaced', charge_expires_at = now()
  where sale_id = v_claim.sale_id and status = 'open' and charge_id = any(p_charge_ids);
  update public.pix_automatic_authorizations set status = 'cancelled', cancellation_reason = 'Comprovante em análise', updated_at = now()
  where sale_id = v_claim.sale_id and id = any(p_authorization_ids) and status in ('created', 'active');
end; $_$;
