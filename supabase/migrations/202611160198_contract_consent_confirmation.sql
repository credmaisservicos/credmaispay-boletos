-- A contract may be accepted only after the customer explicitly confirms the terms.
revoke all on function public.portal_accept_contract(text, text, text) from public, anon, authenticated;

create function public.portal_accept_contract(p_token text, p_full_name text, p_sha256 text, p_accepted boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.customer_portal_links;
  v_contract public.sale_contracts;
  v_customer text;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}');
  v_ip text;
begin
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return 'invalid_link'; end if;
  select * into v_link from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if not found then return 'invalid_link'; end if;
  select * into v_contract from public.sale_contracts where sale_id = v_link.sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select c.full_name into v_customer from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where s.id = v_link.sale_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then
    return 'name_mismatch';
  end if;
  v_ip := coalesce(v_headers ->> 'cf-connecting-ip', split_part(v_headers ->> 'x-forwarded-for', ',', 1), v_headers ->> 'x-real-ip');
  update public.sale_contracts
  set status = 'accepted', accepted_at = now(), accepted_name = left(trim(p_full_name), 180),
      accepted_ip = left(trim(v_ip), 100), accepted_user_agent = left(v_headers ->> 'user-agent', 400), accepted_sha256 = v_contract.body_sha256
  where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  select v_contract.store_id, s.application_id, null, 'contract.accepted',
    jsonb_build_object('sale_id', v_contract.sale_id, 'version', v_contract.template_version, 'sha256', v_contract.body_sha256, 'ip', left(trim(v_ip), 100))
  from public.sales s where s.id = v_contract.sale_id;
  return 'accepted';
end;
$$;

revoke all on function public.portal_accept_contract(text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.portal_accept_contract(text, text, text, boolean) to anon, authenticated;

-- Counter acceptance is authenticated too; the database must enforce its consent and sales capability.
revoke all on function public.store_counter_accept_contract(uuid, text, text) from public, anon, authenticated;

create function public.store_counter_accept_contract(p_sale_id uuid, p_full_name text, p_sha256 text, p_accepted boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_sale public.sales;
  v_contract public.sale_contracts;
  v_customer text;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}');
  v_ip text;
begin
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not (select private.store_can('vender')) then raise exception 'sales capability required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id and store_id = v_store;
  if not found then return 'not_found'; end if;
  if not (select private.store_sees_all()) and not exists (select 1 from public.applications a where a.id = v_sale.application_id and a.created_by = (select auth.uid())) then
    return 'not_found';
  end if;
  if not exists (select 1 from public.customer_verifications v where v.application_id = v_sale.application_id and v.verified_at > now() - interval '24 hours') then
    return 'not_verified';
  end if;
  select * into v_contract from public.sale_contracts where sale_id = p_sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select c.full_name into v_customer from public.applications a join public.customers c on c.id = a.customer_id where a.id = v_sale.application_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then
    return 'name_mismatch';
  end if;
  v_ip := coalesce(v_headers ->> 'cf-connecting-ip', split_part(v_headers ->> 'x-forwarded-for', ',', 1), v_headers ->> 'x-real-ip');
  update public.sale_contracts
  set status = 'accepted', accepted_at = now(), accepted_name = left(trim(p_full_name), 180),
      accepted_ip = left(trim(v_ip), 100), accepted_user_agent = left('balcao da loja · ' || coalesce(v_headers ->> 'user-agent', ''), 400), accepted_sha256 = v_contract.body_sha256
  where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, v_sale.application_id, (select auth.uid()), 'contract.accepted',
    jsonb_build_object('sale_id', p_sale_id, 'version', v_contract.template_version, 'sha256', v_contract.body_sha256, 'ip', left(trim(v_ip), 100), 'channel', 'balcao'));
  return 'accepted';
end; $$;

revoke all on function public.store_counter_accept_contract(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.store_counter_accept_contract(uuid, text, text, boolean) to authenticated;

-- Do not offer or issue Pix for an agreement installment that already has a boleto.
create or replace function public.portal_agreement_pix_target(p_token text, p_number integer)
returns table (
  agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sale_id uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'link required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if p_number is null or p_number not between 1 and 360 then return; end if;
  return query
    select ai.id,
           (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents(ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint,
           a.protocol, c.full_name, c.cpf, c.email, ai.pix_charge_id, ai.pix_copy_paste, ai.pix_expires_at
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = ag.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = v_sale_id and ai.number = p_number and s.status = 'active'
      and ag.status = 'active' and ai.status = 'open' and ai.boleto_url is null and ai.digitable_line is null;
end;
$$;

revoke all on function public.portal_agreement_pix_target(text, integer) from public, anon, authenticated;
grant execute on function public.portal_agreement_pix_target(text, integer) to anon, authenticated;

-- Recheck the boleto guard after the external Asaas request, under the installment lock.
create or replace function public.complete_installment_pix(p_kind text, p_id uuid, p_charge_id text default null,
  p_copy_paste text default null, p_expires_at timestamptz default null, p_amount_cents bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_item public.installments; v_agreement_item public.agreement_installments;
  v_store uuid; v_charge text; v_copy text; v_expiry timestamptz; v_amount bigint; v_payable boolean;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_kind = 'installment' then
    select * into v_item from public.installments where id = p_id for update;
    if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
    v_payable := v_item.status not in ('paid','cancelled') and v_item.agreement_id is null
      and exists (select 1 from public.sales s where s.id = v_item.sale_id and s.status = 'active')
      and not (v_item.provider_charge_id is not null and v_item.pix_copy_paste is null);
    v_store := v_item.store_id; v_charge := v_item.provider_charge_id; v_copy := v_item.pix_copy_paste;
    v_expiry := v_item.pix_expires_at; v_amount := v_item.amount_cents;
  elsif p_kind = 'agreement_installment' then
    select * into v_agreement_item from public.agreement_installments where id = p_id for update;
    if not found then raise exception 'agreement installment not found' using errcode = 'P0002'; end if;
    v_payable := v_agreement_item.status = 'open' and v_agreement_item.boleto_url is null
      and v_agreement_item.digitable_line is null and exists (select 1 from public.agreements a
      join public.sales s on s.id = a.sale_id where a.id = v_agreement_item.agreement_id and a.status = 'active' and s.status = 'active');
    v_store := v_agreement_item.store_id; v_charge := v_agreement_item.pix_charge_id; v_copy := v_agreement_item.pix_copy_paste;
    v_expiry := v_agreement_item.pix_expires_at; v_amount := v_agreement_item.amount_cents;
  else raise exception 'invalid kind' using errcode = '22023'; end if;
  if p_charge_id is not null then
    if length(p_charge_id) not between 1 and 120 or length(coalesce(p_copy_paste,'')) not between 1 and 1000
      or p_expires_at is null or p_expires_at > now() + interval '4 days'
      or p_amount_cents is null or p_amount_cents < v_amount then
      raise exception 'invalid charge details' using errcode = '22023';
    end if;
    perform private.remember_bank_charge(p_charge_id,p_kind,p_id,v_store,p_amount_cents,p_expires_at);
  end if;
  -- Keep the provider charge identity even if a boleto arrived during the bank request.
  if not v_payable then return jsonb_build_object('unavailable',true); end if;
  if v_copy is not null and v_expiry > now() then
    select h.amount_cents into v_amount from public.bank_charge_history h where h.charge_id = v_charge;
    return jsonb_build_object('copyPaste',v_copy,'expiresAt',v_expiry,'amountCents',v_amount);
  end if;
  if p_charge_id is null then return null; end if;
  if p_expires_at <= now() then return jsonb_build_object('unavailable',true); end if;
  if p_kind = 'installment' then
    perform public.attach_installment_charge(p_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  else
    perform public.attach_agreement_installment_charge(p_id,p_charge_id,p_copy_paste,p_expires_at,p_amount_cents);
  end if;
  return jsonb_build_object('copyPaste',p_copy_paste,'expiresAt',p_expires_at,'amountCents',p_amount_cents);
end $$;
revoke all on function public.complete_installment_pix(text,uuid,text,text,timestamptz,bigint) from public, anon, authenticated;
grant execute on function public.complete_installment_pix(text,uuid,text,text,timestamptz,bigint) to service_role;
