CREATE OR REPLACE FUNCTION public.reserve_customer_payment_proof(p_token text, p_sale_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_sale public.sales;
  v_store uuid;
  v_claim uuid;
  v_targets text[];
  v_charge_ids jsonb;
  v_authorizations jsonb;
  v_busy boolean;
  v_unsupported boolean;
begin
  if v_cpf is null then return jsonb_build_object('error', 'invalid_session'); end if;
  select s.store_id into v_store from public.sales s
    join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
    where s.id = p_sale_id and c.cpf = v_cpf;
  if v_store is null then return jsonb_build_object('error', 'invalid'); end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.status = 'cancelled' then return jsonb_build_object('error', 'invalid'); end if;

  delete from public.sale_payment_creations where sale_id = p_sale_id and expires_at <= now();
  if exists(select 1 from public.sale_payment_creations where sale_id = p_sale_id) then return jsonb_build_object('busy', true); end if;
  if not exists(select 1 from public.customer_requests where sale_id = p_sale_id and cpf = v_cpf and kind = 'comprovante' and status = 'open')
    and (select count(*) from public.customer_requests where cpf = v_cpf and created_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('error', 'too_many');
  end if;

  select array_agg(target_reference order by target_reference) into v_targets from (
    select 'entry:' || p_sale_id::text as target_reference where v_sale.entry_status = 'pending'
    union select 'installment:' || i.id::text from public.installments i where i.sale_id = p_sale_id and i.status not in ('paid', 'cancelled')
    union select 'agreement_installment:' || ai.id::text from public.agreement_installments ai
      join public.agreements a on a.id = ai.agreement_id where a.sale_id = p_sale_id and a.status = 'active' and ai.status = 'open'
    union select 'bundle:' || p_sale_id::text where exists(select 1 from public.installment_bundles b where b.sale_id = p_sale_id and b.status = 'open')
    union select 'payoff:' || p_sale_id::text where exists(select 1 from public.sale_payoffs p where p.sale_id = p_sale_id and p.status = 'open')
  ) targets;

  insert into public.sale_payment_creations(sale_id, kind, expires_at)
    values(p_sale_id, 'payment_proof', now() + interval '15 minutes') returning reservation_id into v_claim;

  select exists(select 1 from public.asaas_operations o where o.kind = 'charge' and o.target_reference = any(coalesce(v_targets, array[]::text[]))
    and o.state in ('creating', 'created', 'uncertain') and o.remote_id is null) into v_busy;
  if v_busy then
    delete from public.sale_payment_creations where reservation_id = v_claim;
    return jsonb_build_object('busy', true);
  end if;

  select exists(select 1 from (
    select s.entry_charge_id as charge_id from public.sales s where s.id = p_sale_id and s.entry_status = 'pending'
    union all select i.provider_charge_id from public.installments i where i.sale_id = p_sale_id and i.status not in ('paid', 'cancelled')
    union all select ai.pix_charge_id from public.agreement_installments ai join public.agreements a on a.id = ai.agreement_id
      where a.sale_id = p_sale_id and a.status = 'active' and ai.status = 'open'
    union all select b.charge_id from public.installment_bundles b where b.sale_id = p_sale_id and b.status = 'open'
    union all select p.charge_id from public.sale_payoffs p where p.sale_id = p_sale_id and p.status = 'open'
  ) refs where charge_id is not null and charge_id !~ '^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$')
    or (v_sale.entry_status = 'pending' and v_sale.entry_pix_copy_paste is not null and v_sale.entry_charge_id is null)
    or exists(select 1 from public.installments i where i.sale_id = p_sale_id and i.status not in ('paid', 'cancelled') and i.provider_charge_id is null
      and (i.pix_copy_paste is not null or i.boleto_url is not null or i.digitable_line is not null))
    or exists(select 1 from public.agreement_installments ai join public.agreements a on a.id = ai.agreement_id
      where a.sale_id = p_sale_id and a.status = 'active' and ai.status = 'open' and ai.pix_charge_id is null
        and (ai.pix_copy_paste is not null or ai.boleto_url is not null or ai.digitable_line is not null)) into v_unsupported;
  if v_unsupported then
    delete from public.sale_payment_creations where reservation_id = v_claim;
    return jsonb_build_object('error', 'unsupported_charge');
  end if;

  select coalesce(jsonb_agg(charge_id order by charge_id), '[]'::jsonb) into v_charge_ids from (
    select distinct charge_id from (
      select s.entry_charge_id as charge_id from public.sales s where s.id = p_sale_id and s.entry_status = 'pending'
      union all select i.provider_charge_id from public.installments i where i.sale_id = p_sale_id and i.status not in ('paid', 'cancelled')
      union all select ai.pix_charge_id from public.agreement_installments ai join public.agreements a on a.id = ai.agreement_id
        where a.sale_id = p_sale_id and a.status = 'active' and ai.status = 'open'
      union all select b.charge_id from public.installment_bundles b where b.sale_id = p_sale_id and b.status = 'open'
      union all select p.charge_id from public.sale_payoffs p where p.sale_id = p_sale_id and p.status = 'open'
      union all select 'asaas:' || o.environment || ':' || o.remote_id from public.asaas_operations o
        where o.kind = 'charge' and o.target_reference = any(coalesce(v_targets, array[]::text[]))
          and o.state in ('creating', 'created', 'uncertain') and o.remote_id is not null
    ) all_charges where charge_id is not null
  ) unique_charges;
  if jsonb_array_length(v_charge_ids) > 120 then
    delete from public.sale_payment_creations where reservation_id = v_claim;
    return jsonb_build_object('busy', true);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', pa.id, 'remote_id', pa.remote_id, 'environment', pa.environment) order by pa.id), '[]'::jsonb)
    into v_authorizations from public.pix_automatic_authorizations pa where pa.sale_id = p_sale_id and pa.status in ('created', 'active');
  update public.sale_payment_creations set proof_charge_ids = v_charge_ids, proof_authorizations = v_authorizations where reservation_id = v_claim;
  return jsonb_build_object('reservation_id', v_claim);
end; $_$;
