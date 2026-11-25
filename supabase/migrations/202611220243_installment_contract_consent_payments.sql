-- Require accepted consent before exposing or creating customer payment methods.
-- Historical sales with no contract row keep their existing payment path.
create or replace function private.sale_contract_payment_allowed(p_sale_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_sale_id is not null and (
    exists(select 1 from public.sale_contracts c where c.sale_id=p_sale_id and c.status='accepted')
    or (
      not exists(select 1 from public.sale_contracts c where c.sale_id=p_sale_id)
      and exists(select 1 from public.sales s where s.id=p_sale_id and s.created_at<timestamptz '2026-11-01 00:00:00+00')
    )
  );
$$;
revoke all on function private.sale_contract_payment_allowed(uuid) from public, anon, authenticated;

-- The customer app must not serialize a boleto or digitable line while a contract is pending/cancelled.
alter function public.customer_overview(text) set schema private;
alter function private.customer_overview(text) rename to customer_overview_before_contract_payment_gate;
revoke all on function private.customer_overview_before_contract_payment_gate(text) from public, anon, authenticated, service_role;
create function public.customer_overview(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
  v_purchase jsonb;
  v_purchases jsonb := '[]'::jsonb;
  v_agreement jsonb;
  v_items jsonb;
  v_sale_id uuid;
  v_allowed boolean;
  v_entry_pix text;
  v_ordinal bigint;
begin
  v_result := private.customer_overview_before_contract_payment_gate(p_token);
  if v_result is null then return null; end if;
  for v_purchase, v_ordinal in
    select value, ordinal from jsonb_array_elements(coalesce(v_result->'purchases', '[]'::jsonb)) with ordinality as purchases(value, ordinal)
  loop
    v_sale_id := (v_purchase->>'sale_id')::uuid;
    v_allowed := private.sale_contract_payment_allowed(v_sale_id);
    v_purchase := v_purchase || jsonb_build_object('contract_payment_allowed', v_allowed);
    if v_allowed and not exists(select 1 from public.sale_contracts c where c.sale_id=v_sale_id) then
      select case when s.status='active' and s.entry_status='pending' and s.entry_charge_id is not null
        and s.entry_charge_expires_at>now()
        and coalesce(s.entry_charge_method, 'customer_pix') in ('customer_pix', 'card') then s.entry_pix_copy_paste end
        into v_entry_pix from public.sales s where s.id=v_sale_id
          and v_purchase->>'payment_review_pending' is distinct from 'true'
          and v_purchase->>'payment_update_pending' is distinct from 'true';
      v_purchase := jsonb_set(v_purchase, '{entry_pix}', coalesce(to_jsonb(v_entry_pix), 'null'::jsonb), true);
    end if;
    if not v_allowed then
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

-- Keep the public portal response consistent with the authenticated app, including its existing proof gate.
alter function public.portal_view(text) set schema private;
alter function private.portal_view(text) rename to portal_view_before_contract_payment_gate;
revoke all on function private.portal_view_before_contract_payment_gate(text) from public, anon, authenticated, service_role;
create function public.portal_view(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
  v_sale_id uuid;
  v_allowed boolean;
  v_items jsonb;
  v_agreement jsonb;
  v_entry_pix text;
  v_entry_pix_expires_at timestamptz;
begin
  v_result := private.portal_view_before_contract_payment_gate(p_token);
  if v_result is null then return null; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then return null; end if;
  v_allowed := private.sale_contract_payment_allowed(v_sale_id);
  v_result := v_result || jsonb_build_object('contract_payment_allowed', v_allowed);
  if v_allowed and not exists(select 1 from public.sale_contracts c where c.sale_id=v_sale_id) then
    select case when s.status='active' and s.entry_status='pending' and s.entry_charge_id is not null
      and s.entry_charge_expires_at>now()
      and coalesce(s.entry_charge_method, 'customer_pix') in ('customer_pix', 'card') then s.entry_pix_copy_paste end,
      case when s.status='active' and s.entry_status='pending' and s.entry_charge_id is not null
        and s.entry_charge_expires_at>now()
        and coalesce(s.entry_charge_method, 'customer_pix') in ('customer_pix', 'card') then s.entry_charge_expires_at end
      into v_entry_pix, v_entry_pix_expires_at from public.sales s where s.id=v_sale_id
        and v_result->>'payment_review_pending' is distinct from 'true'
        and v_result->>'payment_update_pending' is distinct from 'true';
    v_result := jsonb_set(v_result, '{entry_pix}', coalesce(to_jsonb(v_entry_pix), 'null'::jsonb), true);
    v_result := jsonb_set(v_result, '{entry_pix_expires_at}', coalesce(to_jsonb(v_entry_pix_expires_at), 'null'::jsonb), true);
  end if;
  if v_allowed then return v_result; end if;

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
revoke all on function public.portal_view(text) from public;
grant execute on function public.portal_view(text) to anon, authenticated;

-- Session and portal Pix targets are the authoritative gate before the server can access Asaas.
alter function public.customer_installment_pix_target(text, uuid, integer) set schema private;
alter function private.customer_installment_pix_target(text, uuid, integer) rename to customer_installment_pix_target_before_contract_consent;
revoke all on function private.customer_installment_pix_target_before_contract_consent(text, uuid, integer) from public, anon, authenticated, service_role;
create function public.customer_installment_pix_target(p_token text, p_sale_id uuid, p_number integer)
returns table (installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz, has_boleto boolean)
language plpgsql volatile security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  if not exists(select 1 from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
    where s.id=p_sale_id and c.cpf=v_cpf and private.sale_contract_payment_allowed(s.id)) then return; end if;
  return query select * from private.customer_installment_pix_target_before_contract_consent(p_token, p_sale_id, p_number);
end; $$;
revoke all on function public.customer_installment_pix_target(text, uuid, integer) from public;
grant execute on function public.customer_installment_pix_target(text, uuid, integer) to anon, authenticated;

alter function public.portal_installment_pix_target(text, integer) set schema private;
alter function private.portal_installment_pix_target(text, integer) rename to portal_installment_pix_target_before_contract_consent;
revoke all on function private.portal_installment_pix_target_before_contract_consent(text, integer) from public, anon, authenticated, service_role;
create function public.portal_installment_pix_target(p_token text, p_number integer)
returns table (installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz, has_boleto boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_sale_id uuid;
begin
  select sale_id into v_sale_id from public.customer_portal_links
  where p_token ~ '^[A-Za-z0-9_-]{43}$' and token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and revoked_at is null and expires_at>now();
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if not private.sale_contract_payment_allowed(v_sale_id) then return; end if;
  return query select * from private.portal_installment_pix_target_before_contract_consent(p_token, p_number);
end; $$;
revoke all on function public.portal_installment_pix_target(text, integer) from public;
grant execute on function public.portal_installment_pix_target(text, integer) to anon, authenticated;

alter function public.customer_agreement_pix_target(text, uuid, integer) set schema private;
alter function private.customer_agreement_pix_target(text, uuid, integer) rename to customer_agreement_pix_target_before_contract_consent;
revoke all on function private.customer_agreement_pix_target_before_contract_consent(text, uuid, integer) from public, anon, authenticated, service_role;
create function public.customer_agreement_pix_target(p_token text, p_sale_id uuid, p_number integer)
returns table (agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  if not exists(select 1 from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
    where s.id=p_sale_id and c.cpf=v_cpf and private.sale_contract_payment_allowed(s.id)) then return; end if;
  return query select * from private.customer_agreement_pix_target_before_contract_consent(p_token, p_sale_id, p_number);
end; $$;
revoke all on function public.customer_agreement_pix_target(text, uuid, integer) from public;
grant execute on function public.customer_agreement_pix_target(text, uuid, integer) to anon, authenticated;

alter function public.portal_agreement_pix_target(text, integer) set schema private;
alter function private.portal_agreement_pix_target(text, integer) rename to portal_agreement_pix_target_before_contract_consent;
revoke all on function private.portal_agreement_pix_target_before_contract_consent(text, integer) from public, anon, authenticated, service_role;
create function public.portal_agreement_pix_target(p_token text, p_number integer)
returns table (agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_sale_id uuid;
begin
  select sale_id into v_sale_id from public.customer_portal_links
  where p_token ~ '^[A-Za-z0-9_-]{43}$' and token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and revoked_at is null and expires_at>now();
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if not private.sale_contract_payment_allowed(v_sale_id) then return; end if;
  return query select * from private.portal_agreement_pix_target_before_contract_consent(p_token, p_number);
end; $$;
revoke all on function public.portal_agreement_pix_target(text, integer) from public;
grant execute on function public.portal_agreement_pix_target(text, integer) to anon, authenticated;

-- Early payoff and bundle quote can return an already-created Pix, so gate these reads too.
alter function public.customer_sale_payoff(text, uuid) set schema private;
alter function private.customer_sale_payoff(text, uuid) rename to customer_sale_payoff_before_contract_consent;
revoke all on function private.customer_sale_payoff_before_contract_consent(text, uuid) from public, anon, authenticated, service_role;
create function public.customer_sale_payoff(p_token text, p_sale_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  if not exists(select 1 from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
    where s.id=p_sale_id and c.cpf=v_cpf and private.sale_contract_payment_allowed(s.id)) then return null; end if;
  return private.customer_sale_payoff_before_contract_consent(p_token, p_sale_id);
end; $$;
revoke all on function public.customer_sale_payoff(text, uuid) from public;
grant execute on function public.customer_sale_payoff(text, uuid) to anon, authenticated;

alter function public.customer_installment_bundle(text, uuid, integer[]) set schema private;
alter function private.customer_installment_bundle(text, uuid, integer[]) rename to customer_installment_bundle_before_contract_consent;
revoke all on function private.customer_installment_bundle_before_contract_consent(text, uuid, integer[]) from public, anon, authenticated, service_role;
create function public.customer_installment_bundle(p_token text, p_sale_id uuid, p_numbers integer[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  if not exists(select 1 from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
    where s.id=p_sale_id and c.cpf=v_cpf and private.sale_contract_payment_allowed(s.id)) then return null; end if;
  return private.customer_installment_bundle_before_contract_consent(p_token, p_sale_id, p_numbers);
end; $$;
revoke all on function public.customer_installment_bundle(text, uuid, integer[]) from public;
grant execute on function public.customer_installment_bundle(text, uuid, integer[]) to anon, authenticated;

-- A reminder link is not a payment credential until the sale contract is accepted.
create or replace function private.issue_payment_link(p_sale_id uuid, p_purpose text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare v_store uuid; v_token text;
begin
  select store_id into v_store from public.sales s
  where s.id=p_sale_id and s.status='active' and private.sale_contract_payment_allowed(s.id);
  if v_store is null then return null; end if;
  v_token := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  insert into public.payment_links (store_id, sale_id, token_hash, purpose, expires_at)
  values (v_store, p_sale_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), p_purpose, now() + interval '7 days');
  return v_token;
end; $$;

create or replace function private.payment_link_sale(p_token text)
returns uuid language sql stable security definer set search_path = '' as $$
  select l.sale_id
  from public.payment_links l join public.sales s on s.id=l.sale_id
  where p_token ~ '^[A-Za-z0-9_-]{43}$'
    and l.token_hash=encode(extensions.digest(p_token,'sha256'),'hex')
    and l.expires_at>now() and s.status='active' and private.sale_contract_payment_allowed(s.id);
$$;

-- Preserve entry payments for legacy sales without a contract row; pending/cancelled contracts remain blocked.
create or replace function public.reserve_entry_payment(p_sale_id uuid, p_method text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales; v_auth public.pix_automatic_authorizations; v_reservation uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_method not in ('customer_pix', 'card', 'store_pix', 'pix_auto') then raise exception 'invalid entry method' using errcode='22023'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status<>'active' or v_sale.entry_status<>'pending' or v_sale.entry_cents<=0
    or not private.sale_contract_payment_allowed(v_sale.id) then
    return jsonb_build_object('unavailable',true);
  end if;
  delete from public.sale_payment_creations where sale_id=v_sale.id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations where sale_id=v_sale.id) then return jsonb_build_object('busy',true); end if;
  select * into v_auth from public.pix_automatic_authorizations
    where sale_id=v_sale.id and status in ('created','active') order by created_at desc limit 1 for update;
  if found then
    if p_method='pix_auto' and (v_auth.status='active' or v_auth.expires_at>now()) then return jsonb_build_object('active',true); end if;
    if p_method<>'pix_auto' and v_auth.status='active' then return jsonb_build_object('active_authorization',true); end if;
  end if;
  if p_method<>'pix_auto' and v_auth.id is null and v_sale.entry_charge_id is not null
    and v_sale.entry_charge_expires_at>now() and coalesce(v_sale.entry_charge_method,'customer_pix')=p_method then
    return jsonb_build_object('active',true);
  end if;
  insert into public.sale_payment_creations(sale_id,kind,expires_at)
  values(v_sale.id,'entry',now()+interval '10 minutes') returning reservation_id into v_reservation;
  return jsonb_build_object('reservation_id',v_reservation,'entry_charge_id',v_sale.entry_charge_id,
    'entry_charge_method',v_sale.entry_charge_method,'entry_charge_expires_at',v_sale.entry_charge_expires_at,'authorization_id',v_auth.id,
    'authorization_remote_id',v_auth.remote_id,'authorization_status',v_auth.status);
end;
$$;
revoke all on function public.reserve_entry_payment(uuid,text) from public,anon,authenticated;
grant execute on function public.reserve_entry_payment(uuid,text) to service_role;

-- Every server-side reservation is checked even if a route or UI regresses.
create function private.guard_customer_payment_creation_contract()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind not in ('entry','installment','payoff','boleto','bundle') then return new; end if;
  perform 1 from public.sales where id=new.sale_id for update;
  if not found or not private.sale_contract_payment_allowed(new.sale_id) then
    raise exception 'sale contract acceptance required' using errcode = '22023';
  end if;
  return new;
end; $$;
revoke all on function private.guard_customer_payment_creation_contract() from public, anon, authenticated;
drop trigger if exists guard_customer_payment_creation_contract on public.sale_payment_creations;
create trigger guard_customer_payment_creation_contract
before insert or update of sale_id, kind on public.sale_payment_creations
for each row execute function private.guard_customer_payment_creation_contract();

-- No provider charge can start before consent, including agreement Pix that uses no reservation row.
create function private.guard_sale_contract_asaas_operation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_kind text; v_target uuid; v_sale_id uuid;
begin
  if new.kind <> 'charge' or new.state not in ('creating','created','uncertain')
    or new.target_reference is null
    or new.target_reference !~* '^(installment|agreement_installment|entry|payoff|bundle):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return new;
  end if;
  v_kind := split_part(new.target_reference, ':', 1);
  v_target := split_part(new.target_reference, ':', 2)::uuid;
  if v_kind='installment' then
    select s.id into v_sale_id from public.installments i join public.sales s on s.id=i.sale_id where i.id=v_target for update of s;
  elsif v_kind='agreement_installment' then
    select s.id into v_sale_id from public.agreement_installments ai join public.agreements a on a.id=ai.agreement_id
      join public.sales s on s.id=a.sale_id where ai.id=v_target for update of s;
  else
    v_sale_id := v_target;
    perform 1 from public.sales where id=v_sale_id for update;
    if not found then v_sale_id := null; end if;
  end if;
  if v_sale_id is not null and not private.sale_contract_payment_allowed(v_sale_id) then
    raise exception 'sale contract acceptance required' using errcode = '22023';
  end if;
  return new;
end; $$;
revoke all on function private.guard_sale_contract_asaas_operation() from public, anon, authenticated;
drop trigger if exists guard_sale_contract_asaas_operation on public.asaas_operations;
create trigger guard_sale_contract_asaas_operation
before insert or update of kind, state, target_reference on public.asaas_operations
for each row execute function private.guard_sale_contract_asaas_operation();

-- Pix Automático is also a payment capability and follows the same consent boundary.
create or replace function private.guard_active_sale_pix_automatic_authorization()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status text; v_cancellation_pending_at timestamptz;
begin
  if new.status not in ('created','active') then return new; end if;
  select status,cancellation_pending_at into v_status,v_cancellation_pending_at from public.sales where id=new.sale_id for update;
  if not found or v_status is distinct from 'active' or v_cancellation_pending_at>now()-interval '10 minutes' then
    raise exception 'sale is not accepting Pix Automatic authorizations' using errcode='22023';
  end if;
  if not private.sale_contract_payment_allowed(new.sale_id) then
    raise exception 'sale contract acceptance required' using errcode='22023';
  end if;
  return new;
end; $$;

notify pgrst, 'reload schema';
