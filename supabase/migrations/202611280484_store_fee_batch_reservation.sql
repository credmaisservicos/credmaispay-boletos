insert into public.feature_flags(key,description) values
  ('network_fee_pix','Pix conjunto para mensalidades da matriz e das filiais autorizadas.');

create function private.network_fee_pix_enabled(p_root uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_root is not null and exists (
    select 1 from public.feature_flags f where f.key = 'network_fee_pix'
      and (f.state = 'on' or (f.state = 'pilot' and exists (
        select 1 from public.feature_flag_stores fs where fs.flag_key = f.key and fs.store_id = p_root
      )))
  );
$$;
revoke all on function private.network_fee_pix_enabled(uuid) from public, anon, authenticated, service_role;

create table private.store_fee_batches (
  id uuid primary key default gen_random_uuid(),
  root_store_id uuid not null references public.stores(id),
  created_by uuid references auth.users(id) on delete set null,
  amount_cents bigint not null check (amount_cents between 1 and 9007199254740991),
  state text not null default 'reserved' check (state in ('reserved', 'issued', 'paid', 'closed')),
  charge_id text unique,
  pix_copy_paste text,
  expires_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  check ((pix_copy_paste is null) = (expires_at is null)),
  check (state <> 'issued' or (charge_id is not null and pix_copy_paste is not null)),
  check ((state = 'paid') = (paid_at is not null))
);
create index store_fee_batches_by_root on private.store_fee_batches (root_store_id, created_at desc);

create table private.store_fee_batch_items (
  batch_id uuid not null references private.store_fee_batches(id),
  fee_id uuid not null references public.store_fees(id),
  amount_cents bigint not null check (amount_cents > 0),
  primary key (batch_id, fee_id)
);

alter table private.store_fee_batches enable row level security;
alter table private.store_fee_batch_items enable row level security;
revoke all on private.store_fee_batches, private.store_fee_batch_items from public, anon, authenticated, service_role;

alter table public.store_fees add column network_batch_id uuid references private.store_fee_batches(id);
create index store_fees_network_batch on public.store_fees (network_batch_id) where network_batch_id is not null;

create function private.store_fee_batch_summary(p_batch_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', b.id, 'state', b.state, 'amount_cents', b.amount_cents,
    'copy_paste', case when b.state = 'issued' and b.expires_at > now() then b.pix_copy_paste end,
    'expires_at', b.expires_at, 'paid_at', b.paid_at,
    'fee_count', (select count(*) from private.store_fee_batch_items i where i.batch_id = b.id)
  )
  from private.store_fee_batches b where b.id = p_batch_id
$$;
revoke all on function private.store_fee_batch_summary(uuid) from public, anon, authenticated, service_role;

create function public.reserve_store_fee_batch(p_fee_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_root uuid := (select private.network_root_id());
  v_ids uuid[];
  v_fee public.store_fees;
  v_batch uuid;
  v_other_batch uuid;
  v_count integer := 0;
  v_amount bigint := 0;
  v_already_reserved integer := 0;
begin
  if v_root is null or not (select private.recent_mfa(300)) then
    raise exception 'matrix administrator with recent verification required' using errcode = '42501';
  end if;
  if not private.network_fee_pix_enabled(v_root) then
    raise exception 'grouped payments are not available' using errcode = '42501';
  end if;
  if array_ndims(p_fee_ids) is distinct from 1 or cardinality(p_fee_ids) not between 2 and 50
    or array_position(p_fee_ids, null) is not null then
    raise exception 'invalid fee selection' using errcode = '22023';
  end if;
  select array_agg(distinct fee.id order by fee.id) into v_ids from unnest(p_fee_ids) fee(id);
  if cardinality(v_ids) <> cardinality(p_fee_ids) then
    raise exception 'invalid fee selection' using errcode = '22023';
  end if;

  perform 1 from public.stores s where s.id = v_root and s.active and s.parent_store_id is null for update;
  if not found or v_root is distinct from (select private.network_root_id()) then
    raise exception 'matrix administrator required' using errcode = '42501';
  end if;
  for v_fee in
    select f.* from public.store_fees f
    join private.network_units() u on u.store_id = f.store_id
    where f.id = any(v_ids)
    order by f.id
    for update of f
  loop
    if v_fee.kind <> 'monthly' or v_fee.status <> 'open' or v_fee.amount_cents <= 0
      or v_fee.charge_id is not null or v_fee.charge_requested_at is not null or v_fee.boleto_url is not null
      or exists (
        select 1 from public.asaas_operations op where op.kind = 'charge'
          and op.target_reference = 'fee:' || v_fee.id::text and op.state in ('creating','created','uncertain')
      ) then
      raise exception 'fee unavailable for grouped payment' using errcode = '22023';
    end if;
    v_count := v_count + 1;
    v_amount := v_amount + v_fee.amount_cents;
    if v_fee.network_batch_id is not null then
      v_already_reserved := v_already_reserved + 1;
      if v_other_batch is not null and v_other_batch <> v_fee.network_batch_id then
        raise exception 'fees belong to another grouped payment' using errcode = '55P03';
      end if;
      v_other_batch := v_fee.network_batch_id;
    end if;
  end loop;

  if v_count <> cardinality(v_ids) then
    raise exception 'fee unavailable for grouped payment' using errcode = '22023';
  end if;
  if v_other_batch is not null then
    if v_already_reserved = v_count and exists (
      select 1 from private.store_fee_batches b
      where b.id = v_other_batch and b.root_store_id = v_root and b.state in ('reserved', 'issued')
        and v_ids = (select array_agg(i.fee_id order by i.fee_id)
          from private.store_fee_batch_items i where i.batch_id = b.id)
    ) then
      return private.store_fee_batch_summary(v_other_batch);
    end if;
    raise exception 'fees belong to another grouped payment' using errcode = '55P03';
  end if;

  insert into private.store_fee_batches(root_store_id,created_by,amount_cents)
  values (v_root,(select auth.uid()),v_amount) returning id into v_batch;
  insert into private.store_fee_batch_items(batch_id,fee_id,amount_cents)
  select v_batch,f.id,f.amount_cents from public.store_fees f where f.id = any(v_ids);
  update public.store_fees set network_batch_id = v_batch where id = any(v_ids);
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values (v_root,(select auth.uid()),'fee.batch_reserved',jsonb_build_object('batch_id',v_batch,'fee_count',v_count,'amount_cents',v_amount));
  return private.store_fee_batch_summary(v_batch);
end;
$$;

revoke all on function public.reserve_store_fee_batch(uuid[]) from public, anon, service_role;
grant execute on function public.reserve_store_fee_batch(uuid[]) to authenticated;


-- A fee reserved by its matrix stays protected from individual billing and manual settlement.
create function private.protect_store_fee_batch()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.network_batch_id is null then return new; end if;
  if new.network_batch_id is distinct from old.network_batch_id then
    if new.network_batch_id is not null or not exists (
      select 1 from private.store_fee_batches b where b.id = old.network_batch_id and b.state in ('paid', 'closed')
    ) then
      raise exception 'grouped payment is active' using errcode = '55P03';
    end if;
    return new;
  end if;
  if row(new.status,new.paid_at,new.paid_method,new.amount_cents,new.store_id,new.kind,new.reference_month,new.charge_id,new.charge_requested_at,
         new.charge_expires_at,new.boleto_url,new.digitable_line,new.pix_copy_paste)
    is distinct from row(old.status,old.paid_at,old.paid_method,old.amount_cents,old.store_id,old.kind,old.reference_month,old.charge_id,old.charge_requested_at,
         old.charge_expires_at,old.boleto_url,old.digitable_line,old.pix_copy_paste) then
    raise exception 'grouped payment is active' using errcode = '55P03';
  end if;
  return new;
end;
$$;
revoke all on function private.protect_store_fee_batch() from public, anon, authenticated, service_role;
create trigger store_fees_protect_network_batch before update on public.store_fees
for each row execute function private.protect_store_fee_batch();

create or replace function public.reserve_store_fee_charge(p_id uuid, p_expected_amount bigint, p_previous_charge text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_fee public.store_fees;
begin
  if not ((select private.operator_can('finance')) or (select private.store_can('mensalidade_pagar'))) then
    raise exception 'finance required' using errcode = '42501';
  end if;
  select * into v_fee from public.store_fees where id = p_id
    and ((select private.operator_can('finance')) or store_id = (select private.current_store_id())) for update;
  if not found then raise exception 'fee not found' using errcode = 'P0002'; end if;
  if not ((select private.operator_can('finance')) or (v_fee.store_id = (select private.current_store_id())
    and (select private.store_can('mensalidade_pagar')))) then raise exception 'finance required' using errcode = '42501'; end if;
  if v_fee.network_batch_id is not null then raise exception 'grouped payment is active' using errcode = '55P03'; end if;
  if v_fee.status <> 'open' or v_fee.amount_cents is distinct from p_expected_amount
    or v_fee.charge_id is distinct from p_previous_charge
    or (v_fee.charge_id is not null and v_fee.charge_expires_at > now()) then
    raise exception 'fee changed or charge active' using errcode = '22023';
  end if;
  update public.store_fees set charge_requested_at = coalesce(charge_requested_at, now()) where id = p_id;
  if v_fee.charge_requested_at is null then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_fee.store_id,(select auth.uid()),'fee.charge_requested',jsonb_build_object('fee_id',p_id,'amount_cents',v_fee.amount_cents));
  end if;
end;
$$;

alter table public.bank_charge_history
  drop constraint bank_charge_history_target_kind_check,
  add constraint bank_charge_history_target_kind_check
    check (target_kind in ('installment', 'agreement_installment', 'entry', 'fee', 'topup', 'payoff', 'bundle', 'fee_batch'));

-- Prevent an Asaas request from starting after its reservation was cancelled.
create function private.guard_store_fee_batch_asaas_claim()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_batch private.store_fee_batches;
  v_fee_batch uuid;
  v_kind text := split_part(new.target_reference, ':', 1);
begin
  if new.kind <> 'charge' or new.state <> 'creating' or v_kind not in ('fee','fee_batch') then return new; end if;
  if v_kind = 'fee' then
    select network_batch_id into v_fee_batch from public.store_fees
      where id = split_part(new.target_reference, ':', 2)::uuid for update;
    if v_fee_batch is not null then
      raise exception 'grouped payment is active' using errcode = '55P03';
    end if;
    return new;
  end if;
  select * into v_batch from private.store_fee_batches
  where id = split_part(new.target_reference, ':', 2)::uuid for update;
  if not found or v_batch.state <> 'reserved' or v_batch.charge_id is not null
    or not private.network_fee_pix_enabled(v_batch.root_store_id)
    or new.store_id <> v_batch.root_store_id or new.amount_cents <> v_batch.amount_cents
    or new.billing_type is distinct from 'PIX'
    or exists (
      select 1 from public.asaas_operations op
      where op.target_reference = new.target_reference and op.environment <> new.environment
    ) then
    raise exception 'grouped payment unavailable for issuance' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_store_fee_batch_asaas_claim() from public, anon, authenticated, service_role;
create trigger guard_store_fee_batch_asaas_claim before insert or update of state on public.asaas_operations
for each row execute function private.guard_store_fee_batch_asaas_claim();

create function private.remember_store_fee_batch_charge(p_batch_id uuid, p_operation public.asaas_operations)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_batch private.store_fee_batches;
  v_charge text := 'asaas:' || p_operation.environment || ':' || p_operation.remote_id;
begin
  select * into v_batch from private.store_fee_batches where id = p_batch_id for update;
  if not found or v_batch.root_store_id <> p_operation.store_id or v_batch.amount_cents <> p_operation.amount_cents
    or p_operation.billing_type is distinct from 'PIX'
    or (v_batch.state = 'closed' and v_batch.charge_id is null)
    or (v_batch.charge_id is not null and v_batch.charge_id <> v_charge) then
    raise exception 'charge does not match the grouped payment' using errcode = '22023';
  end if;
  if v_batch.charge_id is null then
    update private.store_fee_batches set charge_id = v_charge where id = p_batch_id;
  end if;
  perform private.remember_bank_charge(v_charge,'fee_batch',p_batch_id,v_batch.root_store_id,v_batch.amount_cents,null);
end;
$$;
revoke all on function private.remember_store_fee_batch_charge(uuid, public.asaas_operations)
  from public, anon, authenticated, service_role;

create function public.attach_store_fee_batch_pix(p_id uuid, p_charge text, p_copy_paste text, p_expires_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_batch private.store_fee_batches;
begin
  select * into v_batch from private.store_fee_batches where id = p_id for update;
  if not found or v_batch.charge_id is distinct from p_charge or p_charge is null
    or v_batch.state not in ('reserved', 'issued', 'paid') then
    raise exception 'charge does not match the grouped payment' using errcode = '22023';
  end if;
  if v_batch.state = 'paid' then return private.store_fee_batch_summary(p_id); end if;
  if length(coalesce(p_copy_paste, '')) not between 1 and 1000
    or p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '3 days 1 minute' then
    raise exception 'invalid grouped payment Pix' using errcode = '22023';
  end if;
  update private.store_fee_batches
    set state = 'issued', pix_copy_paste = p_copy_paste, expires_at = p_expires_at where id = p_id;
  if v_batch.state = 'reserved' then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values (v_batch.root_store_id,null,'fee.batch_issued',jsonb_build_object('batch_id',p_id,'amount_cents',v_batch.amount_cents));
  end if;
  return private.store_fee_batch_summary(p_id);
end;
$$;
revoke all on function public.attach_store_fee_batch_pix(uuid,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.attach_store_fee_batch_pix(uuid,text,text,timestamptz) to service_role;

create function private.settle_store_fee_batch(p_id uuid, p_charge text, p_amount bigint, p_paid_at timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_batch private.store_fee_batches;
  v_items integer;
  v_matched integer;
  v_paid_at timestamptz := coalesce(p_paid_at, now());
begin
  select * into v_batch from private.store_fee_batches where id = p_id for update;
  if not found or v_batch.charge_id is distinct from p_charge then return 'unknown_charge'; end if;
  if v_batch.state = 'closed' then return 'fee_batch_closed'; end if;
  if p_amount <> v_batch.amount_cents then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values (v_batch.root_store_id,null,'payment.amount_mismatch',jsonb_build_object(
      'batch_id',p_id,'charge_id',p_charge,'expected_cents',v_batch.amount_cents,'received_cents',p_amount));
    return 'amount_mismatch_fee_batch';
  end if;
  if v_batch.state = 'paid' then return 'already_paid'; end if;

  perform 1 from public.store_fees f
    join private.store_fee_batch_items i on i.fee_id = f.id where i.batch_id = p_id order by f.id for update of f;
  select count(*), count(*) filter (where f.network_batch_id = p_id and f.status = 'open' and f.amount_cents = i.amount_cents)
    into v_items, v_matched
  from private.store_fee_batch_items i join public.store_fees f on f.id = i.fee_id
  where i.batch_id = p_id;
  if v_items < 2 or v_items <> v_matched then return 'fee_batch_members_changed'; end if;

  update private.store_fee_batches set state = 'paid', paid_at = v_paid_at, pix_copy_paste = null, expires_at = null where id = p_id;
  update public.store_fees
    set network_batch_id = null, status = 'paid', paid_at = v_paid_at, paid_method = 'bank'
    where network_batch_id = p_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  select f.store_id,null,'fee.paid',jsonb_build_object(
    'fee_id',f.id,'reference_month',f.reference_month,'method','bank','batch_id',p_id)
  from private.store_fee_batch_items i join public.store_fees f on f.id = i.fee_id where i.batch_id = p_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values (v_batch.root_store_id,null,'fee.batch_paid',jsonb_build_object('batch_id',p_id,'amount_cents',p_amount,'fee_count',v_items));
  return 'fee_paid';
end;
$$;
revoke all on function private.settle_store_fee_batch(uuid,text,bigint,timestamptz) from public, anon, authenticated, service_role;

create or replace function public.charge_payer_context(p_reference text, p_store_pays_entry boolean default false)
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
  if p_reference ~ '^fee_batch:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select s.id, jsonb_build_object('name',coalesce(s.legal_name,s.name),'document',coalesce(s.cnpj,s.owner_cpf),'email',s.email)
      into v_store,v_company
    from private.store_fee_batches b join public.stores s on s.id = b.root_store_id
    where b.id = split_part(p_reference, ':', 2)::uuid and b.state in ('reserved','issued') and s.active;
  elsif p_reference ~ '^(fee|topup):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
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

create or replace function public.remember_asaas_charge(p_operation uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v public.asaas_operations;v_kind text;v_id uuid;v_store uuid;begin
 if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501';end if;
 select * into v from public.asaas_operations where id=p_operation and kind='charge';
 if not found or v.remote_id is null or v.customer_id is null then raise exception 'charge not recorded' using errcode='22023';end if;
 v_kind:=split_part(v.target_reference,':',1);v_id:=split_part(v.target_reference,':',2)::uuid;
 -- Aggregate charges receive their real aggregate ID when the existing attach RPC runs.
 if v_kind in ('payoff','bundle') then return;end if;
 if v_kind='fee_batch' then perform private.remember_store_fee_batch_charge(v_id,v);return;end if;
 if v_kind='installment' then select store_id into v_store from public.installments where id=v_id;
 elsif v_kind='agreement_installment' then select store_id into v_store from public.agreement_installments where id=v_id;
 elsif v_kind='entry' then select store_id into v_store from public.sales where id=v_id;
 elsif v_kind='fee' then select store_id into v_store from public.store_fees where id=v_id;
 elsif v_kind='topup' then select store_id into v_store from public.store_credit_topups where id=v_id;
 end if;
 if v_store is distinct from v.store_id then raise exception 'charge store mismatch' using errcode='22023';end if;
 perform private.remember_bank_charge('asaas:'||v.environment||':'||v.remote_id,v_kind,v_id,v_store,v.amount_cents,now()+interval '3 days');
end$$;
revoke all on function public.remember_asaas_charge(uuid) from public,anon,authenticated;
grant execute on function public.remember_asaas_charge(uuid) to service_role;

create or replace function private.apply_bank_payment(
  p_charge_id text,
  p_amount_cents bigint,
  p_paid_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_installment public.installments;
  v_sale public.sales;
  v_fee public.store_fees;
  v_topup public.store_credit_topups;
  v_payoff_id uuid;
  v_bundle_id uuid;
  v_application_id uuid;
  v_outcome text;
  v_charge public.bank_charge_history;
  v_consent_sale_id uuid;
begin
  if p_charge_id is null or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid payment event' using errcode = '22023';
  end if;

  select * into v_charge from public.bank_charge_history where charge_id = p_charge_id;
  if v_charge.target_kind = 'fee_batch' then
    return private.settle_store_fee_batch(v_charge.target_id,p_charge_id,p_amount_cents,p_paid_at);
  end if;
  if p_amount_cents < v_charge.amount_cents then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_charge.store_id,null,'payment.amount_mismatch',jsonb_build_object('charge_id',p_charge_id,'target_kind',v_charge.target_kind,
      'target_id',v_charge.target_id,'expected_cents',v_charge.amount_cents,'received_cents',p_amount_cents));
    return case v_charge.target_kind when 'entry' then 'amount_below_entry' when 'fee' then 'amount_below_fee'
      when 'topup' then 'amount_below_topup' when 'payoff' then 'amount_below_payoff' when 'bundle' then 'amount_below_bundle' else 'amount_below_installment' end;
  end if;

  if v_charge.target_kind = 'entry' then
    v_consent_sale_id := v_charge.target_id;
  elsif v_charge.target_kind = 'installment' then
    select sale_id into v_consent_sale_id from public.installments where id = v_charge.target_id;
  elsif v_charge.target_kind = 'agreement_installment' then
    select a.sale_id into v_consent_sale_id from public.agreement_installments i
      join public.agreements a on a.id = i.agreement_id where i.id = v_charge.target_id;
  elsif v_charge.target_kind = 'payoff' then
    select sale_id into v_consent_sale_id from public.sale_payoffs where id = v_charge.target_id;
  elsif v_charge.target_kind = 'bundle' then
    select sale_id into v_consent_sale_id from public.installment_bundles where id = v_charge.target_id;
  end if;

  if v_consent_sale_id is not null then
    perform 1 from public.sales where id = v_consent_sale_id for update;
    if found and not private.sale_contract_payment_allowed(v_consent_sale_id) then
      return 'contract_consent_missing';
    end if;
  end if;

  select * into v_installment from public.installments where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'installment') for update;
  if found then
    select application_id into v_application_id from public.sales where id = v_installment.sale_id;
    if v_installment.status = 'paid' then
      v_outcome := 'already_paid';
    elsif v_installment.status = 'cancelled' or v_installment.agreement_id is not null
      or not exists (select 1 from public.sales s where s.id = v_installment.sale_id and s.status = 'active') then
      v_outcome := 'installment_cancelled';
    elsif p_amount_cents < v_installment.amount_cents then
      v_outcome := 'amount_below_installment';
      insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
      values (v_installment.store_id, v_application_id, null, 'payment.amount_mismatch',
        jsonb_build_object('installment_id', v_installment.id, 'expected_cents', v_installment.amount_cents, 'received_cents', p_amount_cents));
    else
      perform private.settle_installment(v_installment.id, p_paid_at, 'installment.paid', null, jsonb_build_object('method', 'bank'));
      -- Amount above the installment = late charges kept by CredMaisPay (the payout is unchanged).
      update public.installments set paid_amount_cents = p_amount_cents, late_charges_cents = greatest(p_amount_cents - v_installment.amount_cents, 0) where id = v_installment.id;
      v_outcome := 'installment_paid';
    end if;
  else
    select * into v_sale from public.sales where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'entry') for update;
    if found then
      if v_sale.entry_status = 'paid' then
        v_outcome := 'already_paid';
      elsif v_sale.entry_status <> 'pending' or v_sale.status <> 'active' then
        v_outcome := 'entry_not_pending';
      elsif p_amount_cents < v_sale.entry_cents then
        v_outcome := 'amount_below_entry';
        insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
        values (v_sale.store_id, v_sale.application_id, null, 'payment.amount_mismatch',
          jsonb_build_object('sale_id', v_sale.id, 'expected_cents', v_sale.entry_cents, 'received_cents', p_amount_cents));
      else
        perform private.settle_entry(v_sale.id, p_paid_at, 'entry.paid', null, jsonb_build_object('method', 'bank'));
        v_outcome := 'entry_paid';
      end if;
    else
      select * into v_fee from public.store_fees where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'fee') for update;
      if found then
        if v_fee.status = 'paid' then
          v_outcome := 'already_paid';
        elsif v_fee.status <> 'open' then
          v_outcome := 'fee_not_open';
        elsif v_fee.network_batch_id is not null then
          v_outcome := 'fee_settlement_while_grouped';
        elsif p_amount_cents < v_fee.amount_cents then
          v_outcome := 'amount_below_fee';
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_fee.store_id, null, 'payment.amount_mismatch',
            jsonb_build_object('fee_id', v_fee.id, 'expected_cents', v_fee.amount_cents, 'received_cents', p_amount_cents));
        else
          update public.store_fees set status = 'paid', paid_at = coalesce(p_paid_at, now()), paid_method = 'bank' where id = v_fee.id;
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_fee.store_id, null, 'fee.paid', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month, 'method', 'bank'));
          v_outcome := 'fee_paid';
        end if;
      else
        select * into v_topup from public.store_credit_topups where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'topup') for update;
        if not found then
          select id into v_payoff_id from public.sale_payoffs where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'payoff');
          if v_payoff_id is null then
            -- Existing bundle, payoff and agreement settlement logic is retained.
            select id into v_bundle_id from public.installment_bundles where id = (select h.target_id from public.bank_charge_history h where h.charge_id = p_charge_id and h.target_kind = 'bundle');
            if v_bundle_id is null then
              v_outcome := coalesce(private.settle_agreement_installment_pix(p_charge_id, p_amount_cents, p_paid_at), 'unknown_charge');
            else
              v_outcome := private.settle_installment_bundle(v_bundle_id, p_amount_cents, p_paid_at);
            end if;
          else
            v_outcome := private.settle_sale_payoff(v_payoff_id, p_amount_cents, p_paid_at);
          end if;
        elsif v_topup.status = 'paid' then
          v_outcome := 'already_paid';
        elsif p_amount_cents < v_topup.amount_cents then
          v_outcome := 'amount_below_topup';
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_topup.store_id, null, 'payment.amount_mismatch',
            jsonb_build_object('topup_id', v_topup.id, 'expected_cents', v_topup.amount_cents, 'received_cents', p_amount_cents));
        else
          update public.store_credit_topups set status = 'paid', paid_at = coalesce(p_paid_at, now()) where id = v_topup.id;
          perform private.store_credit_move(v_topup.store_id, 'topup', v_topup.amount_cents, null, v_topup.id, null, null);
          insert into public.audit_events (store_id, actor_id, event_type, details)
          values (v_topup.store_id, null, 'bureau.topup_paid', jsonb_build_object('topup_id', v_topup.id, 'amount_cents', v_topup.amount_cents));
          v_outcome := 'topup_paid';
        end if;
      end if;
    end if;
  end if;

  return v_outcome;
end;
$$;
revoke all on function private.apply_bank_payment(text,bigint,timestamptz) from public, anon, authenticated, service_role;


-- Existing Pix codes remain visible and cancellable after the rollout is switched off.
create function public.store_network_fee_pix_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.network_fee_pix_enabled(r.id) or exists (
    select 1 from private.store_fee_batches b where b.root_store_id = r.id and b.state in ('reserved','issued')
  )
  from (select private.network_root_id() as id) r
$$;

create function public.store_network_fee_pix_page(p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_root uuid := (select private.network_root_id());
  v_enabled boolean := private.network_fee_pix_enabled(v_root);
  v_candidates jsonb := '[]'::jsonb;
  v_total integer := 0;
  v_total_cents bigint := 0;
  v_batches jsonb;
begin
  if v_root is null or not public.store_network_fee_pix_access() then
    raise exception 'grouped payments are not available' using errcode = '42501';
  end if;
  if p_page is null or p_page not between 1 and 100000 then
    raise exception 'invalid monthly fee page' using errcode = '22023';
  end if;

  if v_enabled then
    with eligible as materialized (
      select f.id, s.name as store_name, f.reference_month, f.due_on, f.amount_cents
      from public.store_fees f join private.network_units() u on u.store_id = f.store_id
      join public.stores s on s.id = f.store_id
      where f.kind = 'monthly' and f.status = 'open' and f.amount_cents > 0
        and f.charge_id is null and f.charge_requested_at is null and f.boleto_url is null and f.network_batch_id is null
        and not exists (
          select 1 from public.asaas_operations op where op.kind = 'charge'
            and op.target_reference = 'fee:' || f.id::text and op.state in ('creating','created','uncertain')
        )
    ), visible as (
      select * from eligible order by due_on,id offset ((p_page-1)*50) limit 50
    )
    select (select count(*) from eligible), (select coalesce(sum(amount_cents),0) from eligible),
      coalesce(jsonb_agg(to_jsonb(visible) order by due_on,id),'[]'::jsonb)
    into v_total,v_total_cents,v_candidates
    from visible;
  end if;
  select coalesce(jsonb_agg(private.store_fee_batch_summary(b.id) order by b.created_at desc,b.id),'[]'::jsonb)
    into v_batches from private.store_fee_batches b where b.root_store_id = v_root and b.state in ('reserved','issued');

  return jsonb_build_object('enabled',v_enabled,'fees',v_candidates,'fee_count',v_total,'fee_total_cents',v_total_cents::text,'batches',v_batches);
end;
$$;

create function public.store_fee_batch_payment_context(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_root uuid := (select private.network_root_id());
  v_batch private.store_fee_batches;
begin
  if v_root is null or not (select private.recent_mfa(300)) then
    raise exception 'matrix administrator with recent verification required' using errcode = '42501';
  end if;
  select * into v_batch from private.store_fee_batches where id = p_id and root_store_id = v_root;
  if not found then raise exception 'grouped payment not found' using errcode = 'P0002'; end if;
  return private.store_fee_batch_summary(p_id) || jsonb_build_object('charge_id',v_batch.charge_id);
end;
$$;

revoke all on function public.store_network_fee_pix_access(),public.store_network_fee_pix_page(integer),public.store_fee_batch_payment_context(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.store_network_fee_pix_access(),public.store_network_fee_pix_page(integer),public.store_fee_batch_payment_context(uuid)
  to authenticated;

create function public.close_store_fee_batch(p_id uuid, p_confirmed_charge text, p_actor uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_batch private.store_fee_batches;
begin
  select * into v_batch from private.store_fee_batches where id = p_id for update;
  if not found or not exists (
    select 1 from private.store_network_admins n
    join public.user_memberships m on m.store_id = n.store_id and m.user_id = n.user_id and m.active and m.role = 'store_admin'
    join public.stores s on s.id = m.store_id and s.active and s.parent_store_id is null
    where n.store_id = v_batch.root_store_id and n.user_id = p_actor
  ) then
    raise exception 'matrix administrator required' using errcode = '42501';
  end if;
  if v_batch.state = 'closed' then return true; end if;
  if v_batch.state = 'paid' or v_batch.charge_id is distinct from p_confirmed_charge then return false; end if;
  if v_batch.charge_id is null and exists (
    select 1 from public.asaas_operations op where op.target_reference = 'fee_batch:' || p_id::text
      and op.state in ('creating','created','uncertain')
  ) then
    return false;
  end if;
  update private.store_fee_batches set state = 'closed', pix_copy_paste = null, expires_at = null where id = p_id;
  update public.store_fees set network_batch_id = null where network_batch_id = p_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values (v_batch.root_store_id,p_actor,'fee.batch_closed',jsonb_build_object('batch_id',p_id,'charge_id',p_confirmed_charge));
  return true;
end;
$$;
revoke all on function public.close_store_fee_batch(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.close_store_fee_batch(uuid,text,uuid) to service_role;

create or replace function public.due_uncertain_asaas_charges(p_environment text)
returns table(id uuid,creator uuid,environment text,external_reference text,customer_id text,billing_type text,amount_cents bigint)
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then return; end if;
  -- Promote orphaned group operations to the same two-lookups reconciliation used for uncertain requests.
  with stale as (
    select o.id from public.asaas_operations o
    where o.environment = p_environment and o.kind = 'charge' and o.target_reference like 'fee!_batch:%' escape '!'
      and o.state = 'creating' and o.remote_id is null and o.updated_at <= now() - interval '2 hours'
    order by o.updated_at,o.id limit 5 for update skip locked
  )
  update public.asaas_operations o set state = 'uncertain'
    from stale where o.id = stale.id;
  return query select o.id,o.creator,o.environment,o.external_reference,o.customer_id,o.billing_type,o.amount_cents
  from public.asaas_operations o
  where (select auth.role())='service_role' and o.environment=p_environment and o.kind='charge'
    and o.state='uncertain' and o.remote_id is null and o.updated_at<=now()-interval '2 hours'
    and (o.result->>'recovery_creator' is distinct from o.creator::text
      or (o.result->>'recovery_first_empty_at')::timestamptz<=now()-interval '30 minutes')
  order by hashtextextended(o.id::text,floor(extract(epoch from now())/600)::bigint)
  limit 5;
end;
$$;
revoke all on function public.due_uncertain_asaas_charges(text) from public,anon,authenticated;
grant execute on function public.due_uncertain_asaas_charges(text) to service_role;


create or replace function private.reconciliation_items_before_asaas_refunds()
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
      'amount_below_bundle', 'bundle_installments_changed', 'amount_below_charge', 'contract_consent_missing',
      'amount_mismatch_fee_batch', 'fee_batch_closed', 'fee_batch_members_changed', 'fee_settlement_while_grouped')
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

notify pgrst,'reload schema';
