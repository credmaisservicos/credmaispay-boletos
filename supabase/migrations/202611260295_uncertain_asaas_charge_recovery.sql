-- Provider lookups happen on the server. Only a checked, current attempt can change state.
create function public.reconcile_uncertain_asaas_charge(p_operation uuid,p_creator uuid,
  p_environment text,p_remote_id text,p_actor uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_op public.asaas_operations;
  v_first timestamptz;
  v_event text;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if p_actor is not null and not exists(select 1 from public.user_memberships m
    where m.user_id=p_actor and m.active and m.role='operator' and m.operator_role in ('admin','finance')) then
    raise exception 'finance required' using errcode='42501';
  end if;
  select * into v_op from public.asaas_operations
  where id=p_operation and creator=p_creator and environment=p_environment
    and kind='charge' and state='uncertain' and remote_id is null;
  if not found then return 'changed'; end if;

  -- Keep the sale-first row lock order used by charge creation and cancellation.
  perform 1 from public.sales where id=private.charge_target_sale(v_op.target_reference) for update;
  select * into v_op from public.asaas_operations
  where id=p_operation and creator=p_creator and environment=p_environment
    and kind='charge' and state='uncertain' and remote_id is null for update;
  if not found then return 'changed'; end if;

  if p_remote_id is not null then
    if p_remote_id !~ '^pay_[A-Za-z0-9_-]{1,100}$' or v_op.customer_id is null then
      raise exception 'invalid verified charge' using errcode='22023';
    end if;
    update public.asaas_operations set state='created',remote_id=p_remote_id,updated_at=now() where id=v_op.id;
    perform public.remember_asaas_charge(v_op.id);
    v_event := 'asaas.charge_linked';
  else
    if v_op.updated_at>now()-interval '2 hours' then return 'waiting'; end if;
    if v_op.result->>'recovery_creator'=v_op.creator::text then
      v_first := (v_op.result->>'recovery_first_empty_at')::timestamptz;
    end if;
    if v_first is null then
      update public.asaas_operations set result=result || jsonb_build_object(
        'recovery_creator',v_op.creator,'recovery_first_empty_at',now()) where id=v_op.id;
      return 'checked';
    end if;
    if v_first>now()-interval '30 minutes' then return 'waiting'; end if;
    update public.asaas_operations set state='rejected',updated_at=now(),
      result=result || jsonb_build_object('recovery_second_empty_at',now(),'recovery_reason','confirmed_no_charge')
    where id=v_op.id;
    v_event := 'asaas.charge_missing_confirmed';
  end if;

  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_op.store_id,p_actor,v_event,jsonb_build_object(
    'operation_id',v_op.id,'environment',v_op.environment,'target_reference',v_op.target_reference,
    'first_empty_at',v_first,'remote_id',p_remote_id));
  return case when p_remote_id is null then 'rejected' else 'linked' end;
end;
$$;
revoke all on function public.reconcile_uncertain_asaas_charge(uuid,uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.reconcile_uncertain_asaas_charge(uuid,uuid,text,text,uuid) to service_role;

create function public.due_uncertain_asaas_charges(p_environment text)
returns table(id uuid,creator uuid,environment text,external_reference text,customer_id text,billing_type text,amount_cents bigint)
language sql stable security definer set search_path = '' as $$
  select o.id,o.creator,o.environment,o.external_reference,o.customer_id,o.billing_type,o.amount_cents
  from public.asaas_operations o
  where (select auth.role())='service_role' and o.environment=p_environment and o.kind='charge'
    and o.state='uncertain' and o.remote_id is null and o.updated_at<=now()-interval '2 hours'
    and (o.result->>'recovery_creator' is distinct from o.creator::text
      or (o.result->>'recovery_first_empty_at')::timestamptz<=now()-interval '30 minutes')
  order by hashtextextended(o.id::text,floor(extract(epoch from now())/600)::bigint)
  limit 5;
$$;
revoke all on function public.due_uncertain_asaas_charges(text) from public,anon,authenticated;
grant execute on function public.due_uncertain_asaas_charges(text) to service_role;

create function public.inspect_uncertain_asaas_charge(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('finance')) then
    raise exception 'finance required' using errcode='42501';
  end if;
  return (select jsonb_build_object('id',o.id,'creator',o.creator,'environment',o.environment,
    'external_reference',o.external_reference,'customer_id',o.customer_id,'billing_type',o.billing_type,'amount_cents',o.amount_cents)
    from public.asaas_operations o
    where o.id=p_id and o.kind='charge' and o.state='uncertain' and o.remote_id is null);
end;
$$;
revoke all on function public.inspect_uncertain_asaas_charge(uuid) from public,anon;
grant execute on function public.inspect_uncertain_asaas_charge(uuid) to authenticated;

create or replace function private.reconciliation_items()
returns table (kind text, ref text, happened_at timestamptz, charge_id text, amount_cents bigint, outcome text, store_id uuid)
language sql stable security definer set search_path = '' as $$
  select case when e.outcome = 'unknown_charge' then 'unknown_charge' when e.outcome = 'already_paid' then 'duplicate_payment' else 'payment_problem' end,
    e.id::text, e.received_at, e.charge_id, case when e.outcome like 'asaas:PAYMENT_%' then null else e.amount_cents end, e.outcome,
    coalesce(
      (select h.store_id from public.bank_charge_history h where h.charge_id = e.charge_id),
      (select i.store_id from public.installments i where i.provider_charge_id = e.charge_id limit 1),
      (select s.store_id from public.sales s where s.entry_charge_id = e.charge_id limit 1),
      (select f.store_id from public.store_fees f where f.charge_id = e.charge_id limit 1),
      (select t.store_id from public.store_credit_topups t where t.charge_id = e.charge_id limit 1),
      (select p.store_id from public.sale_payoffs p where p.charge_id = e.charge_id limit 1),
      (select b.store_id from public.installment_bundles b where b.charge_id = e.charge_id limit 1),
      (select o.store_id from public.asaas_operations o
        where e.provider = 'asaas' and o.environment = split_part(e.charge_id, ':', 2)
          and o.remote_id = split_part(e.charge_id, ':', 3) and o.kind = 'charge'
        order by o.created_at desc, o.id desc limit 1))
  from public.provider_webhook_events e
  where (e.outcome in ('unknown_charge', 'already_paid', 'installment_cancelled', 'amount_below_installment', 'entry_not_pending',
      'amount_below_entry', 'fee_not_open', 'amount_below_fee', 'amount_below_topup', 'amount_below_payoff', 'payoff_installments_changed',
      'amount_below_bundle', 'bundle_installments_changed', 'amount_below_charge', 'contract_consent_missing')
      or (e.provider = 'asaas' and e.outcome like 'asaas:PAYMENT_%'))
    and not exists (select 1 from public.reconciliation_reviews r where r.kind = 'payment' and r.ref = e.id::text and r.reopened_at is null)
  union all
  select 'payout_event', p.transfer_id, p.received_at, null, null, case when p.success then 'payout_completed' else coalesce(p.error_code, 'payout_failed') end, null
  from public.pending_payout_events p
  where p.received_at < now() - interval '1 hour'
    and not exists (select 1 from public.reconciliation_reviews r where r.kind = 'payout_event' and r.ref = p.transfer_id and r.reopened_at is null)
  union all
  select 'payout_stuck', p.id::text, p.processing_started_at, null, p.amount_cents, p.last_error_code, p.store_id
  from public.store_payouts p
  where p.status = 'processing' and p.processing_started_at < now() - interval '1 hour'
  union all
  select 'asaas_operation_uncertain', o.id::text, o.updated_at, null::text, o.amount_cents,
    'asaas_creation_pending_reconciliation', o.store_id
  from public.asaas_operations o
  where o.kind='charge' and o.state='uncertain' and o.remote_id is null
$$;

create or replace function public.operator_reconciliation_page(p_kind text default null,p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb;
begin
 if auth.uid() is null or not coalesce((select private.is_operator()),false) then
  raise exception 'operator access required' using errcode='42501';
 end if;
 if p_page is null or p_page not between 1 and 1000000 or
  (p_kind is not null and p_kind not in('unknown_charge','duplicate_payment','payment_problem','payout_event','payout_stuck','asaas_operation_uncertain')) then
  raise exception 'invalid reconciliation filters' using errcode='22023';
 end if;
 with filtered as materialized (
  select x.*,st.name store_name from private.reconciliation_items() x
  left join public.stores st on st.id=x.store_id
  where p_kind is null or x.kind=p_kind
 ), totals as (
  select count(*) item_count from filtered
 ), bounds as (
  select item_count,least(p_page,greatest(1,ceil(item_count/100.0)::integer)) page from totals
 ), items as (
  select * from filtered order by happened_at desc nulls last,kind,ref
  limit 100 offset ((select page from bounds)-1)*100
 )
 select jsonb_build_object('count',b.item_count,'page',b.page,'page_size',100,
  'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.happened_at desc nulls last,i.kind,i.ref) from items i),'[]'::jsonb))
 into v_result from bounds b;
 return v_result;
end $$;

create or replace function public.operator_reconciliation_summary()
returns table (kind text, item_count bigint, amount_cents bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select k.kind, count(x.ref)::bigint, coalesce(sum(x.amount_cents), 0)::bigint
  from unnest(array['unknown_charge', 'duplicate_payment', 'payment_problem', 'payout_event', 'payout_stuck','asaas_operation_uncertain']) as k(kind)
  left join private.reconciliation_items() x on x.kind = k.kind
  group by k.kind;
end;
$$;
