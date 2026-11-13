-- Audit fixes (2026-11-13): authorization NULL bypass, own-only visibility, advance vs entry reversal,
-- stale remote charges, cash balance, atomic product save and CET on a 365-day basis.
-- Accepted contracts are never rewritten: only new/pending contracts use the new template version.

-- ---------------------------------------------------------------------------------------------
-- 1/6/7. Visibility helpers. A NULL comparison never denies, so every check is coalesced to false.
create function private.can_see_application(p_application_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (select private.is_operator())
      or (a.store_id = (select private.current_store_id())
        and ((select private.store_sees_all()) or a.created_by = (select auth.uid())))
    from public.applications a where a.id = p_application_id), false)
$$;
create function private.can_see_sale(p_sale_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_see_application(s.application_id)) from public.sales s where s.id = p_sale_id), false)
$$;
revoke all on function private.can_see_application(uuid), private.can_see_sale(uuid) from public, anon;
grant execute on function private.can_see_application(uuid), private.can_see_sale(uuid) to authenticated;

create or replace function public.create_portal_link(p_sale_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_token text;
  v_last_due date;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if not (select private.can_see_sale(p_sale_id)) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if not (select private.is_operator()) and private.store_is_blocked(v_sale.store_id) then
    raise exception 'store blocked' using errcode = '42501';
  end if;
  if v_sale.status = 'cancelled' then raise exception 'sale cancelled' using errcode = '22023'; end if;

  v_token := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  select max(due_on) into v_last_due from public.installments where sale_id = v_sale.id;
  update public.customer_portal_links set revoked_at = now() where sale_id = v_sale.id and revoked_at is null;
  insert into public.customer_portal_links (store_id, sale_id, token_hash, created_by, expires_at)
  values (v_sale.store_id, v_sale.id, encode(extensions.digest(v_token, 'sha256'), 'hex'), (select auth.uid()),
    greatest(coalesce(v_last_due, current_date)::timestamptz + interval '120 days', now() + interval '30 days'));
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'portal.link_created', jsonb_build_object('sale_id', v_sale.id));
  return v_token;
end;
$$;

create or replace function public.revoke_portal_links(p_sale_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_count integer;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if not (select private.can_see_sale(p_sale_id)) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  update public.customer_portal_links set revoked_at = now() where sale_id = v_sale.id and revoked_at is null;
  get diagnostics v_count = row_count;
  if v_count > 0 then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'portal.link_revoked', jsonb_build_object('sale_id', v_sale.id));
  end if;
  return v_count;
end;
$$;

-- Support: same NULL pattern (an account with no store passed the store comparison).
create or replace function public.reopen_support_ticket(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  select store_id into v_store from public.support_tickets where id = p_id and status = 'closed';
  if v_store is null then raise exception 'ticket not found or not closed' using errcode = 'P0002'; end if;
  if not ((select private.is_operator()) or coalesce(v_store = (select private.current_store_id()), false)) then raise exception 'access denied' using errcode = '42501'; end if;
  update public.support_tickets set status = case when (select private.is_operator()) then 'answered' else 'open' end, closed_at = null, last_message_at = now() where id = p_id;
end$$;

create or replace function public.register_support_attachment(p_ticket_id uuid, p_object_path text, p_file_name text, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_operator boolean := (select private.is_operator()); v_id uuid;
begin
  select store_id into v_store from public.support_tickets where id = p_ticket_id and status <> 'closed';
  if v_store is null then raise exception 'ticket not found or closed' using errcode = 'P0002'; end if;
  if not (v_operator or coalesce(v_store = (select private.current_store_id()), false)) then raise exception 'access denied' using errcode = '42501'; end if;
  if (select count(*) from public.support_attachments where ticket_id = p_ticket_id) >= 20 then raise exception 'too many attachments' using errcode = '22023'; end if;
  insert into public.support_attachments (ticket_id, store_id, from_operator, uploaded_by, object_path, file_name, mime_type, file_size_bytes)
  values (p_ticket_id, v_store, v_operator, (select auth.uid()), p_object_path, left(trim(p_file_name), 120), p_mime, p_size)
  returning id into v_id;
  update public.support_tickets set last_message_at = now(), status = case when v_operator then 'answered' else 'open' end where id = p_ticket_id;
  return v_id;
end$$;

-- 6. Contracts follow the visibility of their sale (own-only staff do not read colleagues' contracts).
drop policy sale_contracts_read on public.sale_contracts;
create policy sale_contracts_read on public.sale_contracts for select to authenticated
  using ((select private.is_operator())
    or (store_id = (select private.current_store_id()) and ((select private.store_sees_all())
      or exists (select 1 from public.sales s join public.applications a on a.id = s.application_id
        where s.id = sale_contracts.sale_id and a.created_by = (select auth.uid())))));

-- 7. Cancel/complete check the proposal's visibility inside the transaction, not only the capability.
create or replace function public.complete_sale(p_application_id uuid, p_first_due_on date)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not ((select private.store_can('vender')) and (select private.store_can('vendas_sensiveis'))) then
    raise exception 'store permission required' using errcode = '42501';
  end if;
  if not (select private.can_see_application(p_application_id)) then
    raise exception 'application not found' using errcode = 'P0002';
  end if;
  return private.complete_sale(p_application_id, p_first_due_on);
end; $$;

create or replace function public.cancel_application(p_application_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.is_operator()) and not ((select private.store_can('vender')) and (select private.store_can('vendas_sensiveis'))) then
    raise exception 'store permission required' using errcode = '42501';
  end if;
  if not (select private.can_see_application(p_application_id)) then
    raise exception 'application not found' using errcode = 'P0002';
  end if;
  perform private.cancel_application(p_application_id, p_reason);
end; $$;

-- ---------------------------------------------------------------------------------------------
-- 2. Reversing a manual entry also cancels the advance that depended on it, or refuses when it was sent.
-- An advance waiting for approval is still unsent.
create or replace function private.cancel_unsent_payouts(p_installment_id uuid, p_entry_sale_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_payout public.store_payouts;
  v_cancelled jsonb := '[]'::jsonb;
begin
  for v_payout in
    select * from public.store_payouts p
    where p.status <> 'cancelled'
      and ((p_installment_id is not null and p.installment_id = p_installment_id)
        or (p_entry_sale_id is not null and p.sale_id = p_entry_sale_id and p.source in ('entry', 'advance')))
    for update
  loop
    -- A payout that was ever claimed by the worker (attempts > 0) or has a transfer id may already be paid.
    if v_payout.status not in ('awaiting_approval', 'pending', 'failed') or v_payout.attempts > 0 or v_payout.provider_transfer_id is not null then
      raise exception 'payout already sent to the bank' using errcode = '22023';
    end if;
    update public.store_payouts
    set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()), cancel_reason = p_reason
    where id = v_payout.id;
    v_cancelled := v_cancelled || jsonb_build_object('payout_id', v_payout.id, 'amount_cents', v_payout.amount_cents,
      'commission_cents', v_payout.commission_cents, 'status', v_payout.status, 'source', v_payout.source);
  end loop;
  return v_cancelled;
end $$;

-- Approval re-checks the sale (same lock order as the reversal: sale, then payout).
create or replace function public.approve_store_advance(p_payout_id uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare v public.store_payouts; v_sale public.sales;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode = '42501'; end if;
  select s.* into v_sale from public.store_payouts p join public.sales s on s.id = p.sale_id
  where p.id = p_payout_id and p.source = 'advance' for update of s;
  if not found then raise exception 'advance not awaiting approval' using errcode = '22023'; end if;
  if v_sale.status not in ('active', 'paid') or (coalesce(v_sale.entry_cents, 0) > 0 and v_sale.entry_status is distinct from 'paid') then
    raise exception 'advance not eligible' using errcode = '22023';
  end if;
  update public.store_payouts set status = 'pending', approved_at = now(), approved_by = (select auth.uid())
  where id = p_payout_id and source = 'advance' and status = 'awaiting_approval'
  returning * into v;
  if not found then raise exception 'advance not awaiting approval' using errcode = '22023'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v.store_id, (select auth.uid()), 'payout.advance_approved', jsonb_build_object('payout_id', v.id, 'sale_id', v.sale_id, 'amount_cents', v.amount_cents));
end $$;

-- ---------------------------------------------------------------------------------------------
-- 3. Every remote charge whose target is no longer owed is swept (idempotent cancel, unpaid charges only).
create or replace function public.stale_installment_boletos(p_environment text, p_limit integer default 20)
returns table (operation_id uuid, remote_id text, result jsonb) language sql stable security definer set search_path = '' as $$
  select o.id, o.remote_id, o.result from public.asaas_operations o
  where o.environment = p_environment and o.kind = 'charge' and o.state = 'created' and o.remote_id is not null
    and coalesce(o.result ->> 'carnet_check', '') = ''
    and (
      exists (select 1 from public.installments i where o.target_reference = 'installment:' || i.id::text and i.status in ('paid', 'cancelled'))
      or exists (select 1 from public.sales s where o.target_reference = 'entry:' || s.id::text and (s.status = 'cancelled' or s.entry_status = 'paid'))
      or exists (select 1 from public.sales s where o.target_reference in ('payoff:' || s.id::text, 'bundle:' || s.id::text) and s.status = 'cancelled')
    )
  order by o.updated_at
  limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;

create or replace function public.stale_agreement_boletos(p_environment text, p_limit integer default 20)
returns table (operation_id uuid, remote_id text, result jsonb) language sql stable security definer set search_path = '' as $$
  select o.id, o.remote_id, o.result from public.asaas_operations o
  join public.agreement_installments i on o.target_reference = 'agreement_installment:' || i.id::text
  join public.agreements a on a.id = i.agreement_id
  join public.sales s on s.id = a.sale_id
  where o.environment = p_environment and o.kind = 'charge' and o.state = 'created' and o.remote_id is not null
    and (i.status in ('paid', 'cancelled') or a.status <> 'active' or s.status = 'cancelled') and coalesce(o.result ->> 'carnet_check', '') = ''
  order by o.updated_at
  limit least(greatest(coalesce(p_limit, 20), 1), 100);
$$;

-- ---------------------------------------------------------------------------------------------
-- 12. Product, variants and related changes in one transaction. Security invoker: the caller's RLS and
-- column grants apply exactly as in the former separate statements.
create function public.save_store_product(p_product_id uuid, p_values jsonb, p_variants jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_id uuid;
  v_existing uuid[];
  v jsonb;
  v_new uuid;
  v_created jsonb := '[]'::jsonb;
  v_index integer := 0;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if jsonb_typeof(p_values) is distinct from 'object' or jsonb_typeof(coalesce(p_variants, '[]'::jsonb)) is distinct from 'array' then
    raise exception 'invalid product' using errcode = '22023';
  end if;
  if p_product_id is null then
    insert into public.store_products (store_id, created_by, kind, niche, category, name, brand, sku, barcode, unit, description,
      price_cents, cost_cents, entry_cents, installment_count, payment_frequency, attributes, track_stock, min_stock, photo_paths)
    values (v_store, (select auth.uid()), p_values->>'kind', p_values->>'niche', p_values->>'category', p_values->>'name', p_values->>'brand',
      p_values->>'sku', p_values->>'barcode', p_values->>'unit', p_values->>'description', (p_values->>'price_cents')::bigint,
      (p_values->>'cost_cents')::bigint, (p_values->>'entry_cents')::bigint, (p_values->>'installment_count')::integer,
      p_values->>'payment_frequency', p_values->'attributes', (p_values->>'track_stock')::boolean, (p_values->>'min_stock')::integer,
      array(select jsonb_array_elements_text(coalesce(p_values->'photo_paths', '[]'::jsonb))))
    returning id into v_id;
  else
    update public.store_products set kind = p_values->>'kind', niche = p_values->>'niche', category = p_values->>'category',
      name = p_values->>'name', brand = p_values->>'brand', sku = p_values->>'sku', barcode = p_values->>'barcode', unit = p_values->>'unit',
      description = p_values->>'description', price_cents = (p_values->>'price_cents')::bigint, cost_cents = (p_values->>'cost_cents')::bigint,
      entry_cents = (p_values->>'entry_cents')::bigint, installment_count = (p_values->>'installment_count')::integer,
      payment_frequency = p_values->>'payment_frequency', attributes = p_values->'attributes', track_stock = (p_values->>'track_stock')::boolean,
      min_stock = (p_values->>'min_stock')::integer, photo_paths = array(select jsonb_array_elements_text(coalesce(p_values->'photo_paths', '[]'::jsonb))),
      updated_at = now()
    where id = p_product_id and store_id = v_store
    returning id into v_id;
    if v_id is null then raise exception 'product not found' using errcode = 'P0002'; end if;
  end if;

  select coalesce(array_agg(id), '{}') into v_existing from public.product_variants where product_id = v_id;
  for v in select * from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) loop
    if v->>'id' is not null and not ((v->>'id')::uuid = any (v_existing)) then
      raise exception 'variant does not belong to product' using errcode = '22023';
    end if;
  end loop;
  update public.product_variants set active = false
  where product_id = v_id and active and id <> all (coalesce(array(select (x->>'id')::uuid from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) x where x->>'id' is not null), '{}'));
  for v in select * from jsonb_array_elements(coalesce(p_variants, '[]'::jsonb)) loop
    if v->>'id' is not null then
      update public.product_variants set attributes = v->'attributes', sku = v->>'sku', price_cents = (v->>'price_cents')::bigint, active = true
      where id = (v->>'id')::uuid and product_id = v_id;
    else
      insert into public.product_variants (store_id, product_id, attributes, sku, price_cents, active)
      values (v_store, v_id, v->'attributes', v->>'sku', (v->>'price_cents')::bigint, true) returning id into v_new;
      v_created := v_created || jsonb_build_object('index', v_index, 'id', v_new);
    end if;
    v_index := v_index + 1;
  end loop;
  return jsonb_build_object('id', v_id, 'created_variants', v_created);
end $$;
revoke all on function public.save_store_product(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_store_product(uuid, jsonb, jsonb) to authenticated;

-- 10. Cash balance (received minus advances) also subtracts the advances completed in the period.
CREATE OR REPLACE FUNCTION public.operator_dashboard(p_since date)
 RETURNS TABLE(store_id uuid, store_name text, store_active boolean, applications bigint, approved bigint, rejected bigint, cancelled bigint, avg_review_minutes numeric, sales bigint, sold_cents bigint, received_cents bigint, credmais_share_cents bigint, open_cents bigint, overdue_cents bigint, payout_pending_cents bigint, payout_completed_cents bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_since timestamptz := (coalesce(p_since, v_today - 30)::timestamp) at time zone 'America/Sao_Paulo';
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with apps as (
    select a.store_id,
      count(*) as applications,
      count(*) filter (where a.status in ('approved', 'sale_completed')) as approved,
      count(*) filter (where a.status = 'rejected') as rejected,
      count(*) filter (where a.status = 'cancelled') as cancelled,
      avg(extract(epoch from (d.first_decision - a.submitted_at)) / 60) filter (where d.first_decision >= a.submitted_at) as avg_review_minutes
    from public.applications a
    left join lateral (
      select min(x.created_at) as first_decision from public.application_decisions x where x.application_id = a.id
    ) d on true
    where coalesce(a.submitted_at, a.created_at) >= v_since and a.status <> 'draft'
    group by a.store_id
  ), sold as (
    select s.store_id, count(*) as sales, sum(s.sale_amount_cents) as sold_cents
    from public.sales s where s.created_at >= v_since group by s.store_id
  ), received as (
    select i.store_id, sum(i.amount_cents) as installment_cents, sum(i.amount_cents - coalesce(p.amount_cents, 0)) as share_cents
    from public.installments i
    left join public.store_payouts p on p.installment_id = i.id and p.status <> 'cancelled'
    where i.status = 'paid' and i.paid_at >= v_since
    group by i.store_id
  ), entries as (
    select s.store_id, sum(s.entry_cents) as entry_cents, sum(s.entry_cents - coalesce(p.amount_cents, 0)) as share_cents
    from public.sales s
    left join public.store_payouts p on p.sale_id = s.id and p.source = 'entry' and p.status <> 'cancelled'
    where s.entry_status = 'paid' and s.entry_paid_at >= v_since
    group by s.store_id
  ), advances as (
    select p.store_id, sum(p.amount_cents) as advance_cents
    from public.store_payouts p
    where p.source = 'advance' and p.status = 'completed' and p.completed_at >= v_since
    group by p.store_id
  ), balances as (
    select i.store_id,
      sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled')) as open_cents,
      sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled') and i.due_on < v_today) as overdue_cents
    from public.installments i group by i.store_id
  ), payouts as (
    select p.store_id,
      sum(p.amount_cents) filter (where p.status in ('awaiting_approval', 'pending', 'processing', 'failed')) as pending_cents,
      sum(p.amount_cents) filter (where p.status = 'completed' and p.completed_at >= v_since) as completed_cents
    from public.store_payouts p group by p.store_id
  )
  select st.id, st.name, st.active,
    coalesce(apps.applications, 0), coalesce(apps.approved, 0), coalesce(apps.rejected, 0), coalesce(apps.cancelled, 0),
    round(apps.avg_review_minutes, 1),
    coalesce(sold.sales, 0), coalesce(sold.sold_cents, 0)::bigint,
    (coalesce(received.installment_cents, 0) + coalesce(entries.entry_cents, 0))::bigint,
    (coalesce(received.share_cents, 0) + coalesce(entries.share_cents, 0) - coalesce(advances.advance_cents, 0))::bigint,
    coalesce(balances.open_cents, 0)::bigint, coalesce(balances.overdue_cents, 0)::bigint,
    coalesce(payouts.pending_cents, 0)::bigint, coalesce(payouts.completed_cents, 0)::bigint
  from public.stores st
  left join apps on apps.store_id = st.id
  left join sold on sold.store_id = st.id
  left join received on received.store_id = st.id
  left join entries on entries.store_id = st.id
  left join advances on advances.store_id = st.id
  left join balances on balances.store_id = st.id
  left join payouts on payouts.store_id = st.id
  order by st.name;
end;
$function$;

-- 15. CET: annual rate from the real cash flows and dates, 365-day basis (CMN Resolution 4,881/2020, art. 4),
-- separate from the commercial effective rate (30-day month). Start date: the sale date, when the credit is granted.
create function private.cet_annual_rate(p_sale_id uuid)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare
  v_sale public.sales; v_start date; v_low numeric := 0; v_high numeric := 1000; v_mid numeric; v_pv numeric; v_financed numeric;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then return null; end if;
  v_start := (v_sale.created_at at time zone 'America/Sao_Paulo')::date;
  v_financed := v_sale.sale_amount_cents - v_sale.entry_cents;
  if v_financed <= 0 then return 0; end if;
  if (select coalesce(sum(amount_cents), 0) from public.installments where sale_id = p_sale_id) <= v_financed then return 0; end if;
  for step in 1..100 loop
    v_mid := (v_low + v_high) / 2;
    select sum(i.amount_cents / power(1 + v_mid, greatest(i.due_on - v_start, 1) / 365.0)) into v_pv from public.installments i where i.sale_id = p_sale_id;
    if v_pv > v_financed then v_low := v_mid; else v_high := v_mid; end if;
  end loop;
  return v_mid;
end; $$;
revoke all on function private.cet_annual_rate(uuid) from public;

create or replace function private.render_contract(p_sale_id uuid)
returns table(version integer, body text)
language plpgsql stable security definer set search_path = '' as $function$
declare
  v_template public.contract_templates;
  v_sale public.sales;
  v_text text;
  v_dues text;
  v_rate numeric;
begin
  select * into v_template from public.contract_templates order by version desc limit 1;
  if not found then return; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  select string_agg(i.installment_number || 'ª parcela: ' || to_char(i.due_on, 'DD/MM/YYYY') || ' - ' || private.brl(i.amount_cents), E'\n' order by i.installment_number)
    into v_dues from public.installments i where i.sale_id = v_sale.id;
  v_rate := coalesce(private.effective_monthly_rate(p_sale_id), 0);
  select
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    v_template.body,
    '{{cliente}}', c.full_name),
    '{{cpf}}', regexp_replace(c.cpf, '(\d{3})(\d{3})(\d{3})(\d{2})', '\1.\2.\3-\4')),
    '{{endereco_cliente}}', coalesce(nullif(concat_ws(', ', nullif(trim(c.address_line), ''),
      case when nullif(trim(c.address_line), '') is not null then coalesce(nullif(trim(c.address_number), ''), 's/n') end,
      nullif(trim(c.address_complement), ''), nullif(trim(c.neighborhood), ''),
      nullif(concat_ws('/', nullif(trim(c.city), ''), nullif(trim(c.state), '')), ''),
      case when nullif(trim(c.postal_code), '') is not null then 'CEP ' || regexp_replace(c.postal_code, '(\d{5})(\d{3})', '\1-\2') end), ''), 'Endereço não informado')),
    '{{loja}}', coalesce(nullif(st.legal_name, ''), st.name)),
    '{{documento_loja}}', private.person_document(st.person_type, st.cnpj, st.owner_cpf)),
    '{{endereco_loja}}', coalesce(nullif(concat_ws(', ', nullif(trim(st.address_line), ''), nullif(trim(st.address_number), ''),
      nullif(trim(st.address_complement), ''), nullif(trim(st.neighborhood), ''),
      nullif(concat_ws('/', nullif(trim(st.city), ''), nullif(trim(st.state), '')), '')), ''), 'Endereço não informado')),
    '{{protocolo}}', a.protocol),
    '{{produto}}', coalesce(nullif(a.sale_description, ''), 'Compra no crediário')),
    '{{valor_venda}}', private.brl(v_sale.sale_amount_cents)),
    '{{entrada}}', private.brl(v_sale.entry_cents)),
    '{{valor_financiado}}', private.brl(v_sale.sale_amount_cents - v_sale.entry_cents)),
    '{{acrescimo_total}}', private.brl(greatest(v_sale.total_installments_cents - (v_sale.sale_amount_cents - v_sale.entry_cents), 0))),
    '{{total_a_prazo}}', private.brl(v_sale.entry_cents + v_sale.total_installments_cents)),
    '{{taxa_mensal}}', private.rate_text(v_rate)),
    '{{taxa_anual}}', private.rate_text(power(1 + v_rate, 12) - 1)),
    '{{cet_anual}}', private.rate_text(coalesce(private.cet_annual_rate(p_sale_id), 0))),
    '{{parcelas}}', v_sale.installment_count::text),
    '{{frequencia}}', case v_sale.payment_frequency when 'weekly' then 'semanal' when 'fortnightly' then 'quinzenal' else 'mensal' end),
    '{{total_parcelas}}', private.brl(v_sale.total_installments_cents)),
    '{{vencimentos}}', coalesce(v_dues, '')),
    '{{multa}}', private.pct(s.late_fee_bps)),
    '{{juros}}', private.pct(s.late_interest_monthly_bps) || ' ao mês'),
    '{{credora}}', coalesce(nullif(s.beneficiary_legal_name, ''), 'CredMaisPay')),
    '{{documento_credora}}', coalesce('CNPJ ' || nullif(regexp_replace(s.beneficiary_cnpj, '([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9]{2})', '\1.\2.\3/\4-\5'), ''), 'CNPJ não informado')),
    '{{endereco_credora}}', coalesce(nullif(s.beneficiary_address, ''), 'Endereço não informado')),
    '{{contato_credora}}', coalesce(nullif(concat_ws(' · ', nullif(s.support_phone, ''), nullif(s.support_email, '')), ''), 'Canais informados no carnê')),
    '{{data}}', to_char((now() at time zone 'America/Sao_Paulo')::date, 'DD/MM/YYYY'))
  into v_text
  from public.applications a
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = v_sale.store_id
  cross join public.platform_settings s
  where a.id = v_sale.application_id and s.singleton;
  version := v_template.version;
  body := v_text;
  return next;
end; $function$;

-- Only future/regenerated contracts use this version.
lock table public.contract_templates in share row exclusive mode;
insert into public.contract_templates(version, body)
select coalesce(max(version), 0) + 1, $template$TERMO DE COMPRA E CRÉDITO
Protocolo: {{protocolo}} | Data: {{data}}

CREDORA — CREDMAISPAY: {{credora}}, {{documento_credora}}. Endereço: {{endereco_credora}}. Atendimento: {{contato_credora}}.

LOJA VENDEDORA: {{loja}}, {{documento_loja}}. Endereço: {{endereco_loja}}.

CLIENTE: {{cliente}}, CPF {{cpf}}. Endereço: {{endereco_cliente}}.

1. COMPRA E CRÉDITO
A LOJA vende ao CLIENTE o produto ou serviço: {{produto}}. A CREDORA concede o crédito descrito neste termo e recebe os pagamentos. A LOJA é responsável pela venda, entrega, garantia e troca do produto, conforme os direitos do consumidor.

2. VALORES E CONDIÇÕES
Preço à vista da compra: {{valor_venda}}
Entrada: {{entrada}}
Valor financiado: {{valor_financiado}}
Acréscimo total do parcelamento: {{acrescimo_total}}
Taxa efetiva: {{taxa_mensal}} ao mês e {{taxa_anual}} ao ano (taxa comercial, mês de 30 dias).
Custo efetivo total (CET): {{cet_anual}} ao ano, calculado sobre os valores e as datas efetivas das parcelas, em base de 365 dias, sem outras tarifas para o CLIENTE.
Quantidade de parcelas: {{parcelas}} | Frequência: {{frequencia}}
Total das parcelas: {{total_parcelas}}
TOTAL A PAGAR, INCLUINDO A ENTRADA: {{total_a_prazo}}

3. VENCIMENTOS
{{vencimentos}}

4. COMO PAGAR
As parcelas são pagas à CREDORA por boleto ou Pix disponibilizados no carnê e nos canais oficiais. A entrada é paga pela opção disponibilizada na compra, inclusive cartão quando habilitado. O pagamento à CREDORA quita a obrigação correspondente após a confirmação financeira. Se não receber a cobrança, solicite-a antes do vencimento. As tarifas do provedor de pagamento são custo da CREDORA e não aumentam a dívida do CLIENTE.

5. EM CASO DE ATRASO
Sobre a parcela vencida incidem multa de {{multa}} e juros de {{juros}}, proporcionais aos dias de atraso. Após 30 dias, as parcelas seguintes podem ser cobradas antecipadamente, com desconto proporcional do acréscimo. A inclusão do nome em cadastros de proteção ao crédito depende de aviso prévio e das regras aplicáveis. A cobrança deve ocorrer sem constrangimento.

6. PAGAMENTO ANTECIPADO E DIREITOS
O CLIENTE pode antecipar parcelas ou quitar o saldo, com redução proporcional do acréscimo. Compras realizadas fora do estabelecimento comercial, inclusive pela internet, telefone ou em domicílio, podem ser desfeitas em até 7 dias, conforme o direito de arrependimento. Permanecem preservados os direitos relativos à entrega, garantia e troca.

7. COMUNICAÇÃO E DADOS PESSOAIS
Os dados do CLIENTE são utilizados para análise, formalização, atendimento e cobrança desta operação, conforme a Política de Privacidade e a LGPD. Os contatos cadastrados podem receber lembretes e avisos desta compra por WhatsApp, SMS, e-mail e telefone. Para dúvidas, correção de dados ou exercício dos seus direitos, utilize os canais de atendimento da CREDORA.

8. ACEITE ELETRÔNICO
Antes de aceitar, o CLIENTE deve ler o termo completo e conferir os valores e vencimentos. O aceite é registrado pela confirmação das condições e do nome completo no link pessoal ou aplicativo. São vinculados ao documento a data, a hora, o IP, a versão e o código de integridade do texto. Aceitar este termo não realiza um pagamento. O CLIENTE pode baixar uma cópia em PDF. Fica assegurado o foro do domicílio do CLIENTE.$template$
from public.contract_templates;

-- 9. A Pix Automático first payment settles without a local operation; its receipt is recorded with no operation.
alter table public.asaas_receipts alter column operation_id drop not null;
