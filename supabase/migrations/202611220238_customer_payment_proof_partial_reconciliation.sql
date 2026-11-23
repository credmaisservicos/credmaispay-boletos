-- A failed partial cancellation must not expose stale customer payment instructions or forget
-- provider cancellations that have already succeeded.
create function private.customer_payment_proof_pending(p_sale_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.sale_payment_creations c
    where c.sale_id = p_sale_id and c.kind = 'payment_proof' and c.expires_at > now())
    or exists(select 1 from public.customer_requests r
      where r.sale_id = p_sale_id and r.kind = 'comprovante' and r.status = 'open');
$$;
revoke all on function private.customer_payment_proof_pending(uuid) from public, anon, authenticated;

create function public.reconcile_customer_payment_proof_cancellations(
  p_reservation_id uuid, p_charge_ids text[], p_authorization_ids uuid[]
)
returns void language plpgsql security definer set search_path = '' as $$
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
end; $$;
revoke all on function public.reconcile_customer_payment_proof_cancellations(uuid, text[], uuid[]) from public, anon, authenticated;
grant execute on function public.reconcile_customer_payment_proof_cancellations(uuid, text[], uuid[]) to service_role;

-- Extend the authenticated customer's overview with a temporary update state and redact old codes.
alter function public.customer_overview(text) set schema private;
alter function private.customer_overview(text) rename to customer_overview_before_payment_proof_reconciliation;
revoke all on function private.customer_overview_before_payment_proof_reconciliation(text) from public, anon, authenticated, service_role;
create function public.customer_overview(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
  v_purchase jsonb;
  v_purchases jsonb := '[]'::jsonb;
  v_items jsonb;
  v_agreement jsonb;
  v_sale_id uuid;
  v_review boolean;
  v_update boolean;
  v_ordinal bigint;
begin
  v_result := private.customer_overview_before_payment_proof_reconciliation(p_token);
  if v_result is null then return null; end if;
  for v_purchase, v_ordinal in
    select value, ordinal from jsonb_array_elements(coalesce(v_result->'purchases', '[]'::jsonb)) with ordinality as purchases(value, ordinal)
  loop
    v_sale_id := (v_purchase->>'sale_id')::uuid;
    select exists(select 1 from public.customer_requests r where r.sale_id = v_sale_id and r.kind = 'comprovante' and r.status = 'open')
      into v_review;
    v_update := not v_review and exists(select 1 from public.sale_payment_creations c
      where c.sale_id = v_sale_id and c.kind = 'payment_proof' and c.expires_at > now());
    v_purchase := v_purchase || jsonb_build_object('payment_review_pending', v_review, 'payment_update_pending', v_update);
    if v_review or v_update then
      v_purchase := jsonb_set(v_purchase, '{entry_pix}', 'null'::jsonb, true);
      select coalesce(jsonb_agg(value - 'boleto_url' - 'digitable_line' order by ordinal), '[]'::jsonb) into v_items
      from jsonb_array_elements(coalesce(v_purchase->'installments', '[]'::jsonb)) with ordinality as items(value, ordinal);
      v_purchase := jsonb_set(v_purchase, '{installments}', v_items, true);
      v_agreement := v_purchase->'agreement';
      if jsonb_typeof(v_agreement) = 'object' then
        select coalesce(jsonb_agg(value - 'boleto_url' - 'digitable_line' order by ordinal), '[]'::jsonb) into v_items
        from jsonb_array_elements(coalesce(v_agreement->'installments', '[]'::jsonb)) with ordinality as items(value, ordinal);
        v_agreement := jsonb_set(v_agreement, '{installments}', v_items, true);
        v_purchase := jsonb_set(v_purchase, '{agreement}', v_agreement, true);
      end if;
    end if;
    v_purchases := v_purchases || jsonb_build_array(v_purchase);
  end loop;
  return jsonb_set(v_result, '{purchases}', v_purchases, true);
end; $$;
revoke all on function public.customer_overview(text) from public;
grant execute on function public.customer_overview(text) to anon, authenticated;

-- Extend the anonymous portal gate for a retained partial-cancellation claim.
create or replace function public.portal_view(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
  v_sale_id uuid;
  v_review boolean;
  v_update boolean;
  v_items jsonb;
  v_agreement jsonb;
begin
  v_result := private.portal_view_before_proof_gate(p_token);
  if v_result is null then return null; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then return null; end if;
  select exists(select 1 from public.customer_requests r where r.sale_id = v_sale_id and r.kind = 'comprovante' and r.status = 'open')
    into v_review;
  v_update := not v_review and exists(select 1 from public.sale_payment_creations c
    where c.sale_id = v_sale_id and c.kind = 'payment_proof' and c.expires_at > now());
  v_result := v_result || jsonb_build_object('payment_review_pending', v_review, 'payment_update_pending', v_update);
  if not v_review and not v_update then return v_result; end if;

  v_result := jsonb_set(v_result, '{entry_pix}', 'null'::jsonb, true);
  v_result := jsonb_set(v_result, '{entry_pix_expires_at}', 'null'::jsonb, true);
  select coalesce(jsonb_agg(value - 'boleto_url' - 'digitable_line' order by ordinal), '[]'::jsonb) into v_items
  from jsonb_array_elements(coalesce(v_result->'installments', '[]'::jsonb)) with ordinality as items(value, ordinal);
  v_result := jsonb_set(v_result, '{installments}', v_items, true);
  v_agreement := v_result->'agreement';
  if jsonb_typeof(v_agreement) = 'object' then
    select coalesce(jsonb_agg(value - 'boleto_url' - 'digitable_line' order by ordinal), '[]'::jsonb) into v_items
    from jsonb_array_elements(coalesce(v_agreement->'installments', '[]'::jsonb)) with ordinality as items(value, ordinal);
    v_agreement := jsonb_set(v_agreement, '{installments}', v_items, true);
    v_result := jsonb_set(v_result, '{agreement}', v_agreement, true);
  end if;
  return v_result;
end; $$;
revoke all on function public.portal_view(text) from public, anon, authenticated;
grant execute on function public.portal_view(text) to anon, authenticated;

-- Hide any existing Pix from every public customer target while cancellation is being reconciled.
alter function public.customer_installment_pix_target(text, uuid, integer) set schema private;
alter function private.customer_installment_pix_target(text, uuid, integer) rename to customer_installment_pix_target_before_proof_reconciliation;
revoke all on function private.customer_installment_pix_target_before_proof_reconciliation(text, uuid, integer) from public, anon, authenticated, service_role;
create function public.customer_installment_pix_target(p_token text, p_sale_id uuid, p_number integer)
returns table (installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz, has_boleto boolean)
language plpgsql volatile security definer set search_path = '' as $$
begin
  if private.customer_session_cpf(p_token) is null then raise exception 'session required' using errcode = '42501'; end if;
  if private.customer_payment_proof_pending(p_sale_id) then return; end if;
  return query select * from private.customer_installment_pix_target_before_proof_reconciliation(p_token, p_sale_id, p_number);
end; $$;
revoke all on function public.customer_installment_pix_target(text, uuid, integer) from public;
grant execute on function public.customer_installment_pix_target(text, uuid, integer) to anon, authenticated;

alter function public.portal_installment_pix_target(text, integer) set schema private;
alter function private.portal_installment_pix_target(text, integer) rename to portal_installment_pix_target_before_proof_reconciliation;
revoke all on function private.portal_installment_pix_target_before_proof_reconciliation(text, integer) from public, anon, authenticated, service_role;
create function public.portal_installment_pix_target(p_token text, p_number integer)
returns table (installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz, has_boleto boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_sale_id uuid;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'link required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if private.customer_payment_proof_pending(v_sale_id) then return; end if;
  return query select * from private.portal_installment_pix_target_before_proof_reconciliation(p_token, p_number);
end; $$;
revoke all on function public.portal_installment_pix_target(text, integer) from public;
grant execute on function public.portal_installment_pix_target(text, integer) to anon, authenticated;

alter function public.portal_agreement_pix_target(text, integer) set schema private;
alter function private.portal_agreement_pix_target(text, integer) rename to portal_agreement_pix_target_before_proof_reconciliation;
revoke all on function private.portal_agreement_pix_target_before_proof_reconciliation(text, integer) from public, anon, authenticated, service_role;
create function public.portal_agreement_pix_target(p_token text, p_number integer)
returns table (agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_sale_id uuid;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'link required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if private.customer_payment_proof_pending(v_sale_id) then return; end if;
  return query select * from private.portal_agreement_pix_target_before_proof_reconciliation(p_token, p_number);
end; $$;
revoke all on function public.portal_agreement_pix_target(text, integer) from public;
grant execute on function public.portal_agreement_pix_target(text, integer) to anon, authenticated;

alter function public.customer_agreement_pix_target(text, uuid, integer) set schema private;
alter function private.customer_agreement_pix_target(text, uuid, integer) rename to customer_agreement_pix_target_before_proof_reconciliation;
revoke all on function private.customer_agreement_pix_target_before_proof_reconciliation(text, uuid, integer) from public, anon, authenticated, service_role;
create function public.customer_agreement_pix_target(p_token text, p_sale_id uuid, p_number integer)
returns table (agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.customer_session_cpf(p_token) is null then raise exception 'session required' using errcode = '42501'; end if;
  if private.customer_payment_proof_pending(p_sale_id) then return; end if;
  return query select * from private.customer_agreement_pix_target_before_proof_reconciliation(p_token, p_sale_id, p_number);
end; $$;
revoke all on function public.customer_agreement_pix_target(text, uuid, integer) from public;
grant execute on function public.customer_agreement_pix_target(text, uuid, integer) to anon, authenticated;

alter function public.pay_link_installment_pix_target(text, integer) set schema private;
alter function private.pay_link_installment_pix_target(text, integer) rename to pay_link_installment_pix_target_before_proof_reconciliation;
revoke all on function private.pay_link_installment_pix_target_before_proof_reconciliation(text, integer) from public, anon, authenticated, service_role;
create function public.pay_link_installment_pix_target(p_token text, p_number integer)
returns table (installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz, has_boleto boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_sale_id uuid := private.payment_link_sale(p_token);
begin
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if private.customer_payment_proof_pending(v_sale_id) then return; end if;
  return query select * from private.pay_link_installment_pix_target_before_proof_reconciliation(p_token, p_number);
end; $$;
revoke all on function public.pay_link_installment_pix_target(text, integer) from public;
grant execute on function public.pay_link_installment_pix_target(text, integer) to anon, authenticated;

alter function public.pay_link_agreement_pix_target(text, integer) set schema private;
alter function private.pay_link_agreement_pix_target(text, integer) rename to pay_link_agreement_pix_target_before_proof_reconciliation;
revoke all on function private.pay_link_agreement_pix_target_before_proof_reconciliation(text, integer) from public, anon, authenticated, service_role;
create function public.pay_link_agreement_pix_target(p_token text, p_number integer)
returns table (agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_sale_id uuid := private.payment_link_sale(p_token);
begin
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if private.customer_payment_proof_pending(v_sale_id) then return; end if;
  return query select * from private.pay_link_agreement_pix_target_before_proof_reconciliation(p_token, p_number);
end; $$;
revoke all on function public.pay_link_agreement_pix_target(text, integer) from public;
grant execute on function public.pay_link_agreement_pix_target(text, integer) to anon, authenticated;

alter function public.customer_sale_payoff(text, uuid) set schema private;
alter function private.customer_sale_payoff(text, uuid) rename to customer_sale_payoff_before_proof_reconciliation;
revoke all on function private.customer_sale_payoff_before_proof_reconciliation(text, uuid) from public, anon, authenticated, service_role;
create function public.customer_sale_payoff(p_token text, p_sale_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if private.customer_session_cpf(p_token) is null then raise exception 'session required' using errcode = '42501'; end if;
  if private.customer_payment_proof_pending(p_sale_id) then return null; end if;
  return private.customer_sale_payoff_before_proof_reconciliation(p_token, p_sale_id);
end; $$;
revoke all on function public.customer_sale_payoff(text, uuid) from public;
grant execute on function public.customer_sale_payoff(text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';
