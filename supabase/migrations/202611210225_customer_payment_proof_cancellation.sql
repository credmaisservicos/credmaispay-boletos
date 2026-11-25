-- A customer proof request is opened only after every payable Asaas charge and authorization for the sale is cancelled.
alter table public.sale_payment_creations add column proof_charge_ids jsonb;
alter table public.sale_payment_creations add column proof_authorizations jsonb;

alter table public.sale_payment_creations drop constraint if exists sale_payment_creations_kind_check;
alter table public.sale_payment_creations add constraint sale_payment_creations_kind_check
  check (kind in ('installment', 'payoff', 'boleto', 'bundle', 'entry', 'manual_writeoff', 'payment_proof'));
alter table public.sale_payment_creations drop constraint if exists sale_payment_creations_check;
alter table public.sale_payment_creations add constraint sale_payment_creations_check check (
  (kind in ('installment', 'boleto') and installment_id is not null and bundle_numbers is null)
  or (kind in ('manual_writeoff', 'payment_proof') and bundle_numbers is null and installment_id is null)
  or (kind in ('payoff', 'entry') and installment_id is null and bundle_numbers is null)
  or (kind = 'bundle' and installment_id is null and bundle_numbers is not null and cardinality(bundle_numbers) between 2 and 48)
);

-- Serialize all Asaas charge claims with a proof reservation, including renegotiated installments.
create or replace function public.claim_asaas_operation(p_store uuid,p_environment text,p_kind text,p_key text,p_reference text,
 p_hash text,p_amount bigint,p_billing text,p_external text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v public.asaas_operations;
  v_generation uuid;
  v_key text;
  v_external text;
  v_sale_id uuid;
  v_installment_id uuid;
  v_reference_kind text;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_environment||':'||p_kind||':'||p_reference,0));
  if p_kind='charge' and p_reference ~* '^(installment|agreement_installment|entry|payoff|bundle):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_reference_kind:=split_part(p_reference,':',1);
    if v_reference_kind='installment' then
      v_installment_id:=split_part(p_reference,':',2)::uuid;
      select s.id into v_sale_id from public.installments i join public.sales s on s.id=i.sale_id
        where i.id=v_installment_id for update of s;
    elsif v_reference_kind='agreement_installment' then
      v_installment_id:=split_part(p_reference,':',2)::uuid;
      select s.id into v_sale_id from public.agreement_installments ai
        join public.agreements a on a.id=ai.agreement_id join public.sales s on s.id=a.sale_id
        where ai.id=v_installment_id for update of s;
    else
      v_sale_id:=split_part(p_reference,':',2)::uuid;
      perform 1 from public.sales where id=v_sale_id for update;
    end if;
    if v_sale_id is not null and exists(select 1 from public.sale_payment_creations c
      where c.sale_id=v_sale_id and c.expires_at>now()
        and (c.kind='payment_proof' or (c.kind='manual_writeoff'
          and (v_installment_id is null or c.installment_id=v_installment_id or c.installment_id is null)))) then
      if exists(select 1 from public.sale_payment_creations c where c.sale_id=v_sale_id and c.kind='manual_writeoff' and c.expires_at>now()) then
        raise exception 'manual payment write-off in progress' using errcode='55P03';
      end if;
      raise exception 'payment proof is under review' using errcode='55P03';
    end if;
    if v_sale_id is not null and exists(select 1 from public.customer_requests r
      where r.sale_id=v_sale_id and r.kind='comprovante' and r.status='open') then
      raise exception 'payment proof is under review' using errcode='55P03';
    end if;
  end if;
  select * into v from public.asaas_operations where environment=p_environment and kind=p_kind and target_reference=p_reference
    and state in ('creating','created','uncertain') for update;
  if found then
    if v.store_id<>p_store or v.request_hash<>p_hash or v.amount_cents<>p_amount or v.billing_type is distinct from p_billing then
      raise exception 'active operation differs; reconcile or cancel at Asaas first' using errcode='22023';
    end if;
    return to_jsonb(v)||jsonb_build_object('owner',false);
  end if;
  select id into v_generation from public.asaas_operations where environment=p_environment and kind=p_kind and target_reference=p_reference and state='closed' order by created_at desc,id desc limit 1;
  v_key:=p_key||case when v_generation is null then '' else ':'||v_generation::text end;
  v_external:=p_external||case when v_generation is null then '' else ':'||v_generation::text end;
  insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,amount_cents,billing_type,external_reference)
  values(p_store,p_environment,p_kind,v_key,p_reference,p_hash,p_amount,p_billing,v_external)
  on conflict(environment,kind,operation_key) do update set state='creating',creator=gen_random_uuid(),updated_at=now()
  where asaas_operations.state='rejected' and asaas_operations.request_hash=excluded.request_hash
  returning * into v;
  if not found then raise exception 'operation already closed' using errcode='22023'; end if;
  return to_jsonb(v)||jsonb_build_object('owner',true);
end
$$;
revoke all on function public.claim_asaas_operation(uuid,text,text,text,text,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.claim_asaas_operation(uuid,text,text,text,text,text,bigint,text,text) to service_role;

create or replace function private.guard_customer_payment_proof()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'comprovante' then
    if new.sale_id is null or (select auth.role()) is distinct from 'service_role' then
      raise exception 'payment proof reservation required' using errcode = '42501';
    end if;
    perform 1 from public.sales where id = new.sale_id for update;
    if not exists(select 1 from public.sale_payment_creations c where c.sale_id = new.sale_id
      and c.kind = 'payment_proof' and c.expires_at > now()) then
      raise exception 'payment proof reservation required' using errcode = '42501';
    end if;
  end if;
  return new;
end; $$;

create or replace function private.guard_payment_creation_during_proof()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind not in ('manual_writeoff', 'payment_proof') then
    perform 1 from public.sales where id = new.sale_id for update;
    if exists(select 1 from public.customer_requests r where r.sale_id = new.sale_id and r.kind = 'comprovante' and r.status = 'open') then
      raise exception 'payment proof is under review' using errcode = '22023';
    end if;
  end if;
  return new;
end; $$;

create or replace function private.guard_new_customer_charge_during_proof()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid; v_new_charge boolean := false;
begin
  if tg_table_name = 'sales' then
    v_sale_id := new.id;
    if tg_op = 'INSERT' then
      v_new_charge := new.entry_charge_id is not null or new.entry_pix_copy_paste is not null or new.entry_charge_expires_at > now();
    else
      v_new_charge := (new.entry_charge_id is distinct from old.entry_charge_id and new.entry_charge_id is not null)
        or (new.entry_pix_copy_paste is distinct from old.entry_pix_copy_paste and new.entry_pix_copy_paste is not null)
        or (new.entry_charge_expires_at is distinct from old.entry_charge_expires_at and new.entry_charge_expires_at > now());
    end if;
  elsif tg_table_name = 'installments' then
    v_sale_id := new.sale_id;
    if tg_op = 'INSERT' then
      v_new_charge := new.provider_charge_id is not null or new.pix_copy_paste is not null or new.pix_expires_at > now()
        or new.boleto_url is not null or new.digitable_line is not null;
    else
      v_new_charge := (new.provider_charge_id is distinct from old.provider_charge_id and new.provider_charge_id is not null)
        or (new.pix_copy_paste is distinct from old.pix_copy_paste and new.pix_copy_paste is not null)
        or (new.pix_expires_at is distinct from old.pix_expires_at and new.pix_expires_at > now())
        or (new.boleto_url is distinct from old.boleto_url and new.boleto_url is not null)
        or (new.digitable_line is distinct from old.digitable_line and new.digitable_line is not null);
    end if;
  elsif tg_table_name = 'agreement_installments' then
    select sale_id into v_sale_id from public.agreements where id = new.agreement_id;
    if tg_op = 'INSERT' then
      v_new_charge := new.pix_charge_id is not null or new.pix_copy_paste is not null or new.pix_expires_at > now()
        or new.boleto_url is not null or new.digitable_line is not null;
    else
      v_new_charge := (new.pix_charge_id is distinct from old.pix_charge_id and new.pix_charge_id is not null)
        or (new.pix_copy_paste is distinct from old.pix_copy_paste and new.pix_copy_paste is not null)
        or (new.pix_expires_at is distinct from old.pix_expires_at and new.pix_expires_at > now())
        or (new.boleto_url is distinct from old.boleto_url and new.boleto_url is not null)
        or (new.digitable_line is distinct from old.digitable_line and new.digitable_line is not null);
    end if;
  end if;

  if v_new_charge and v_sale_id is not null then
    perform 1 from public.sales where id = v_sale_id for update;
    if exists(select 1 from public.sale_payment_creations c where c.sale_id = v_sale_id and c.kind = 'payment_proof' and c.expires_at > now())
      or exists(select 1 from public.customer_requests r where r.sale_id = v_sale_id and r.kind = 'comprovante' and r.status = 'open') then
      raise exception 'payment proof is under review' using errcode = '22023';
    end if;
  end if;
  return new;
end; $$;

create or replace function public.reserve_customer_payment_proof(p_token text, p_sale_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
end; $$;
revoke all on function public.reserve_customer_payment_proof(text, uuid) from public;
grant execute on function public.reserve_customer_payment_proof(text, uuid) to anon, authenticated;

create function public.customer_payment_proof_snapshot(p_reservation_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_claim public.sale_payment_creations;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_claim from public.sale_payment_creations where reservation_id = p_reservation_id and kind = 'payment_proof' and expires_at > now();
  if not found then raise exception 'payment proof reservation expired' using errcode = '22023'; end if;
  return jsonb_build_object('charge_ids', coalesce(v_claim.proof_charge_ids, '[]'::jsonb),
    'authorizations', coalesce(v_claim.proof_authorizations, '[]'::jsonb));
end; $$;
revoke all on function public.customer_payment_proof_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.customer_payment_proof_snapshot(uuid) to service_role;

create function public.complete_customer_payment_proof(p_reservation_id uuid, p_message text, p_charge_ids jsonb, p_authorizations jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_claim public.sale_payment_creations; v_sale public.sales; v_cpf text; v_name text; v_request_id uuid; v_store uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_message is null or length(trim(p_message)) not between 3 and 2000 then raise exception 'invalid proof message' using errcode = '22023'; end if;
  select * into v_claim from public.sale_payment_creations where reservation_id = p_reservation_id and kind = 'payment_proof' and expires_at > now() for update;
  if not found then raise exception 'payment proof reservation expired' using errcode = '22023'; end if;
  if p_charge_ids is distinct from coalesce(v_claim.proof_charge_ids, '[]'::jsonb)
    or p_authorizations is distinct from coalesce(v_claim.proof_authorizations, '[]'::jsonb) then
    raise exception 'payment cancellation set changed' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = v_claim.sale_id for update;
  if not found or v_sale.status = 'cancelled' then raise exception 'sale unavailable' using errcode = '22023'; end if;
  select c.cpf, c.full_name into v_cpf, v_name from public.applications a join public.customers c on c.id = a.customer_id where a.id = v_sale.application_id;
  if v_cpf is null then raise exception 'customer unavailable' using errcode = '22023'; end if;

  select id into v_request_id from public.customer_requests where sale_id = v_sale.id and cpf = v_cpf and kind = 'comprovante' and status = 'open' limit 1 for update;
  if v_request_id is null then
    if (select count(*) from public.customer_requests where cpf = v_cpf and created_at > now() - interval '1 day') >= 10 then
      raise exception 'too many customer requests' using errcode = '22023';
    end if;
    insert into public.customer_requests(cpf, customer_name, store_id, sale_id, kind, message)
      values(v_cpf, v_name, v_sale.store_id, v_sale.id, 'comprovante', trim(p_message)) returning id into v_request_id;
    insert into public.user_notifications(user_id, store_id, event_type, href, details)
      select m.user_id, v_sale.store_id, 'customer.request', '/operador/atendimentos', jsonb_build_object('kind', 'comprovante', 'name', v_name)
      from public.user_memberships m where m.role = 'operator' and m.active;
  end if;

  update public.asaas_operations o set state = 'closed', updated_at = now()
    where o.kind = 'charge' and o.state in ('creating', 'created', 'uncertain') and o.remote_id is not null
      and ('asaas:' || o.environment || ':' || o.remote_id) in (select jsonb_array_elements_text(p_charge_ids));
  update public.pix_automatic_authorizations pa set status = 'cancelled', cancellation_reason = 'Comprovante em análise', updated_at = now()
    where pa.id in (select (value->>'id')::uuid from jsonb_array_elements(p_authorizations) as items(value))
      and pa.sale_id = v_sale.id and pa.status in ('created', 'active');
  update public.sales set entry_pix_copy_paste = null, entry_charge_expires_at = now()
    where id = v_sale.id and entry_status = 'pending';
  update public.installments set provider_charge_id = null, pix_copy_paste = null, pix_expires_at = now(), boleto_url = null, digitable_line = null
    where sale_id = v_sale.id and status not in ('paid', 'cancelled');
  update public.agreement_installments ai set pix_charge_id = null, pix_copy_paste = null, pix_expires_at = now(), boleto_url = null, digitable_line = null
    from public.agreements a where ai.agreement_id = a.id and a.sale_id = v_sale.id and ai.status = 'open';
  update public.installment_bundles set status = 'replaced', charge_expires_at = now() where sale_id = v_sale.id and status = 'open';
  update public.sale_payoffs set status = 'replaced', charge_expires_at = now() where sale_id = v_sale.id and status = 'open';
  delete from public.sale_payment_creations where reservation_id = p_reservation_id;
  return jsonb_build_object('request_id', v_request_id);
end; $$;
revoke all on function public.complete_customer_payment_proof(uuid, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.complete_customer_payment_proof(uuid, text, jsonb, jsonb) to service_role;

revoke all on function private.guard_customer_payment_proof(), private.guard_payment_creation_during_proof(), private.guard_new_customer_charge_during_proof()
  from public, anon, authenticated;
notify pgrst, 'reload schema';
