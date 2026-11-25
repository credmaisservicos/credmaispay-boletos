-- Use the signed sale's company for every buyer-funded Asaas charge.
create function private.charge_target_sale(p_reference text)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_match text[] := regexp_match(p_reference, '^(installment|agreement_installment|entry|payoff|bundle|pix-auto-entry):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$');
  v_id uuid;
begin
  if v_match is null then return null; end if;
  v_id := v_match[2]::uuid;
  if v_match[1] = 'installment' then
    return (select i.sale_id from public.installments i where i.id = v_id);
  elsif v_match[1] = 'agreement_installment' then
    return (select a.sale_id from public.agreement_installments i
      join public.agreements a on a.id = i.agreement_id and a.store_id = i.store_id where i.id = v_id);
  end if;
  return v_id;
end;
$$;
revoke all on function private.charge_target_sale(text) from public, anon, authenticated;

create function private.company_payment_allowed(p_sale_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.sale_contract_payment_allowed(p_sale_id)
    and exists (
      select 1 from public.sale_contracts c join public.sales s on s.id = c.sale_id
      where c.sale_id = p_sale_id and c.store_id = s.store_id
        and c.status = 'accepted' and c.accepted_sha256 = c.body_sha256
        and c.accepted_pdf_sha256 is not null and c.accepted_pdf_path is not null
        and c.accepted_channel is not null
        and lower(regexp_replace(trim(c.accepted_name), '\s+', ' ', 'g')) =
            lower(regexp_replace(trim(s.buyer_company->>'representative_name'), '\s+', ' ', 'g'))
    );
$$;
revoke all on function private.company_payment_allowed(uuid) from public, anon, authenticated;

create function public.charge_payer_context(p_reference text, p_store_pays_entry boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_sale public.sales;
  v_store uuid;
  v_kind text := split_part(p_reference, ':', 1);
  v_company jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_store_pays_entry and v_kind is distinct from 'entry' then return null; end if;
  if p_reference ~ '^(fee|topup):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if v_kind = 'fee' then
      select store_id into v_store from public.store_fees where id = split_part(p_reference, ':', 2)::uuid;
    else
      select store_id into v_store from public.store_credit_topups where id = split_part(p_reference, ':', 2)::uuid;
    end if;
  else
    select * into v_sale from public.sales where id = private.charge_target_sale(p_reference);
    if not found then return null; end if;
    v_store := v_sale.store_id;
    if v_sale.buyer_company is not null then
      if v_sale.status <> 'active' or not private.company_payment_allowed(v_sale.id) then return null; end if;
      if not coalesce(p_store_pays_entry, false) then
        v_company := jsonb_build_object(
          'name', v_sale.buyer_company->>'legal_name', 'document', v_sale.buyer_company->>'cnpj');
      end if;
    end if;
  end if;
  if v_store is null then return null; end if;
  return jsonb_build_object('store_id', v_store, 'company_payer', v_company);
end;
$$;
revoke all on function public.charge_payer_context(text, boolean) from public, anon, authenticated;
grant execute on function public.charge_payer_context(text, boolean) to service_role;

-- Revalidate under the sale lock when a provider operation is first claimed or retried.
create function private.guard_company_asaas_claim()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.sales;
begin
  select * into v_sale from public.sales
  where id = private.charge_target_sale(new.target_reference) and buyer_company is not null for update;
  if found and (v_sale.store_id is distinct from new.store_id
    or v_sale.status <> 'active' or not private.company_payment_allowed(v_sale.id)) then
    raise exception 'company payment requires an active sale and accepted contract evidence' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_company_asaas_claim() from public, anon, authenticated;
create trigger guard_company_asaas_claim
before insert or update of state on public.asaas_operations
for each row when (new.kind in ('charge', 'authorization') and new.state = 'creating')
execute function private.guard_company_asaas_claim();

create function private.guard_company_boleto_attachment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.sales;
  v_reference text;
  v_charge text;
begin
  if new.boleto_url is null and new.digitable_line is null then return new; end if;
  if tg_table_name = 'installments' then
    select * into v_sale from public.sales where id = new.sale_id;
    v_reference := 'installment:' || new.id;
    v_charge := new.provider_charge_id;
  else
    select s.* into v_sale from public.agreements a join public.sales s on s.id = a.sale_id and s.store_id = a.store_id
    where a.id = new.agreement_id;
    v_reference := 'agreement_installment:' || new.id;
    v_charge := new.pix_charge_id;
  end if;
  if v_sale.buyer_company is null then return new; end if;
  if (select auth.role()) is distinct from 'service_role' or v_sale.store_id is distinct from new.store_id or v_sale.status <> 'active'
    or not exists (
      select 1 from public.asaas_operations o
      where o.store_id = v_sale.store_id and o.target_reference = v_reference
        and o.kind = 'charge' and o.billing_type = 'BOLETO' and o.state = 'created' and o.customer_id is not null
        and 'asaas:' || o.environment || ':' || o.remote_id = v_charge
    ) then
    raise exception 'company boleto requires a verified Asaas charge' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_company_boleto_attachment() from public, anon, authenticated;
create trigger guard_company_installment_boleto
before insert or update of boleto_url, digitable_line on public.installments
for each row execute function private.guard_company_boleto_attachment();
create trigger guard_company_agreement_boleto
before insert or update of boleto_url, digitable_line on public.agreement_installments
for each row execute function private.guard_company_boleto_attachment();
