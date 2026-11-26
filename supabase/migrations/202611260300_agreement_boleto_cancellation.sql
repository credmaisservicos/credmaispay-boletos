alter table public.sale_payment_creations add column agreement_actor_id uuid references auth.users(id);
alter table public.sale_payment_creations drop constraint sale_payment_creations_kind_check, drop constraint sale_payment_creations_check;
alter table public.sale_payment_creations add constraint sale_payment_creations_kind_check
  check (kind in ('installment','payoff','boleto','bundle','entry','manual_writeoff','payment_proof','agreement'));
alter table public.sale_payment_creations add constraint sale_payment_creations_check check (
  (kind in ('installment','boleto') and installment_id is not null and agreement_installment_id is null and bundle_numbers is null)
  or (kind='manual_writeoff' and bundle_numbers is null and num_nonnulls(installment_id,agreement_installment_id)<=1)
  or (kind in ('payment_proof','payoff','entry') and installment_id is null and agreement_installment_id is null and bundle_numbers is null)
  or (kind in ('bundle','agreement') and installment_id is null and agreement_installment_id is null and bundle_numbers is not null
    and cardinality(bundle_numbers) between (case when kind='agreement' then 1 else 2 end) and 48)
);
alter table public.sale_payment_creations add constraint agreement_actor_matches_kind
  check ((kind='agreement')=(agreement_actor_id is not null));

create function private.agreement_installment_numbers(p_sale_id uuid,p_ids uuid[])
returns integer[] language sql stable set search_path = '' as $$
  select case when count(*)=cardinality(p_ids) and count(*) between 1 and 48 then array_agg(i.installment_number order by i.installment_number) end
  from public.installments i
  where i.sale_id=p_sale_id and i.id=any(p_ids) and i.status not in ('paid','cancelled') and i.agreement_id is null;
$$;
revoke all on function private.agreement_installment_numbers(uuid,uuid[]) from public,anon,authenticated;

create function private.agreement_payment_blocked(p_sale_id uuid,p_ids uuid[],p_replace_boleto boolean)
returns boolean language sql stable set search_path = '' as $$
  select private.customer_payment_proof_pending(p_sale_id)
    or exists(select 1 from public.sale_payoffs p where p.sale_id=p_sale_id and p.status='open')
    or exists(select 1 from public.installment_bundles b where b.sale_id=p_sale_id and b.status='open' and b.installment_ids && p_ids)
    or exists(select 1 from public.installments i where i.sale_id=p_sale_id and i.id=any(p_ids)
      and private.installment_blocks_consolidated_payment(i,p_replace_boleto));
$$;
revoke all on function private.agreement_payment_blocked(uuid,uuid[],boolean) from public,anon,authenticated;

create function public.reserve_agreement_boletos(
  p_sale_id uuid default null,p_installment_ids uuid[] default null,p_proposal_id uuid default null,
  p_discount_bps integer default null,p_entry_cents bigint default null,
  p_installment_count integer default null,p_first_due_on date default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.sales;
  v_numbers integer[];
  v_id uuid;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_charges_on date:=v_today;
  v_original bigint;
  v_late bigint;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if p_proposal_id is not null then
    select a.sale_id,a.installment_ids,a.discount_bps,a.entry_cents,a.installment_count,greatest(a.first_due_on,v_today),
      least(v_today,greatest((a.created_at at time zone 'America/Sao_Paulo')::date,v_today-5))
    into p_sale_id,p_installment_ids,p_discount_bps,p_entry_cents,p_installment_count,p_first_due_on,v_charges_on
    from public.agreement_proposals a
    where a.id=p_proposal_id and a.status='accepted';
    if not found then return null; end if;
  end if;
  if not coalesce(p_discount_bps between 0 and 10000 and p_entry_cents>=0 and p_installment_count between 1 and 48
    and p_first_due_on between v_today and v_today+90,false) then return null; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status<>'active' or v_sale.cancellation_pending_at>now()-interval '10 minutes'
    or exists(select 1 from public.agreements a where a.sale_id=p_sale_id and a.status='active') then return null; end if;
  delete from public.sale_payment_creations where sale_id=p_sale_id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations where sale_id=p_sale_id) then return null; end if;
  v_numbers:=private.agreement_installment_numbers(p_sale_id,p_installment_ids);
  if v_numbers is null or private.agreement_payment_blocked(p_sale_id,p_installment_ids,true) then return null; end if;
  select sum(i.amount_cents),sum(private.late_charges_cents(i.amount_cents,i.due_on,v_charges_on))
  into v_original,v_late from public.installments i where i.id=any(p_installment_ids);
  if v_original+v_late-round(v_late::numeric*p_discount_bps/10000)-p_entry_cents<p_installment_count then return null; end if;
  insert into public.sale_payment_creations(sale_id,kind,bundle_numbers,agreement_actor_id,expires_at)
  values(p_sale_id,'agreement',v_numbers,(select auth.uid()),now()+interval '10 minutes') returning reservation_id into v_id;
  return jsonb_build_object('reservation_id',v_id,'boleto_charge_ids',private.reserved_installment_boleto_ids(p_sale_id,v_numbers));
end;
$$;
revoke all on function public.reserve_agreement_boletos(uuid,uuid[],uuid,integer,bigint,integer,date) from public,anon;
grant execute on function public.reserve_agreement_boletos(uuid,uuid[],uuid,integer,bigint,integer,date) to authenticated;

-- Pix Automático can claim a provider operation without the usual boleto/Pix reservation.
create function private.block_installment_creation_during_agreement()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_sale uuid; v_number integer;
begin
  if new.kind<>'charge' or new.state<>'creating'
    or new.target_reference !~ '^installment:[0-9a-f-]{36}$' then return new; end if;
  select s.id,i.installment_number into v_sale,v_number
  from public.sales s join public.installments i on i.sale_id=s.id
  where i.id=split_part(new.target_reference,':',2)::uuid for update of s;
  if exists(select 1 from public.sale_payment_creations c
    where c.sale_id=v_sale and c.kind='agreement' and c.expires_at>now() and v_number=any(c.bundle_numbers)) then
    raise exception 'installment agreement is in progress' using errcode='55P03';
  end if;
  return new;
end;
$$;
revoke all on function private.block_installment_creation_during_agreement() from public,anon,authenticated;
create trigger agreement_provider_charge_guard before insert or update of state on public.asaas_operations
  for each row execute function private.block_installment_creation_during_agreement();

create or replace function public.reconcile_reserved_installment_boleto(p_reservation_id uuid,p_charge_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_sale_id uuid;
  v_claim public.sale_payment_creations;
  v_item public.installments;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if p_charge_id is null or p_charge_id !~ '^asaas:(sandbox|production):pay_[A-Za-z0-9_-]{1,80}$' then
    raise exception 'invalid boleto reference' using errcode='22023';
  end if;

  select sale_id into v_sale_id from public.sale_payment_creations where reservation_id=p_reservation_id;
  perform 1 from public.sales where id=v_sale_id and status='active' for update;
  if not found then raise exception 'sale unavailable' using errcode='22023'; end if;
  select * into v_claim from public.sale_payment_creations
  where sale_id=v_sale_id and reservation_id=p_reservation_id and kind in ('payoff','bundle','agreement') and expires_at>now()
  for update;
  if not found then raise exception 'payment reservation expired' using errcode='22023'; end if;

  select i.* into v_item from public.installments i
  where i.sale_id=v_sale_id and i.provider_charge_id=p_charge_id
    and i.status not in ('paid','cancelled') and i.agreement_id is null
    and (v_claim.kind='payoff' or i.installment_number=any(v_claim.bundle_numbers))
  for update;
  if not found or not private.installment_tracked_boleto(v_item) then
    raise exception 'boleto does not match reservation' using errcode='22023';
  end if;

  update public.asaas_operations set state='closed',updated_at=now()
  where store_id=v_item.store_id and kind='charge' and target_reference='installment:'||v_item.id::text
    and billing_type='BOLETO' and state='created' and p_charge_id='asaas:'||environment||':'||remote_id;
  if not found then raise exception 'boleto operation changed' using errcode='22023'; end if;

  update public.installments set provider_charge_id=null,pix_copy_paste=null,pix_expires_at=null,boleto_url=null,digitable_line=null
  where id=v_item.id;
end;
$$;

drop function public.confirm_agreement_proposal(uuid);
drop function public.create_agreement(uuid,uuid[],integer,bigint,integer,date,text,date);

create function public.create_agreement(
  p_sale_id uuid, p_installment_ids uuid[], p_discount_bps integer, p_entry_cents bigint, p_installment_count integer,
  p_first_due_on date, p_note text default null, p_charges_on date default null, p_reservation_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_charges_on date;
  v_item record;
  v_original bigint := 0;
  v_late bigint := 0;
  v_share bigint := 0;
  v_discount bigint;
  v_total bigint;
  v_rest bigint;
  v_part bigint;
  v_remainder bigint;
  v_agreement uuid;
  v_offset integer;
  v_numbers integer[];
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  -- Late fees as of p_charges_on (the day of an accepted proposal, at most 5 days ago); default today.
  v_charges_on := least(v_today, greatest(coalesce(p_charges_on, v_today), v_today - 5));
  if p_installment_ids is null or cardinality(p_installment_ids) = 0 or p_discount_bps is null or p_discount_bps not between 0 and 10000
    or p_entry_cents is null or p_entry_cents < 0 or p_installment_count is null or p_installment_count not between 1 and 48
    or p_first_due_on is null or p_first_due_on < v_today or p_first_due_on > v_today + 90 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid agreement terms' using errcode = '22023';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found or v_sale.status <> 'active' or v_sale.cancellation_pending_at>now()-interval '10 minutes' then raise exception 'sale not active' using errcode = '22023'; end if;
  if exists (select 1 from public.agreements where sale_id = v_sale.id and status = 'active') then
    raise exception 'sale already has an active agreement' using errcode = '22023';
  end if;
  v_numbers:=private.agreement_installment_numbers(p_sale_id,p_installment_ids);
  if v_numbers is null or private.agreement_payment_blocked(p_sale_id,p_installment_ids,false) then
    raise exception 'agreement has unsettled payment instructions' using errcode='22023';
  end if;
  if (p_reservation_id is null and exists(select 1 from public.sale_payment_creations where sale_id=p_sale_id and expires_at>now()))
    or (p_reservation_id is not null and not exists(select 1 from public.sale_payment_creations
      where sale_id=p_sale_id and kind='agreement' and reservation_id=p_reservation_id and expires_at>now()
        and agreement_actor_id=(select auth.uid()) and bundle_numbers=v_numbers)) then
    raise exception 'agreement payment reservation changed' using errcode='55P03';
  end if;
  if (select count(*) from public.installments where id = any(p_installment_ids) and sale_id = v_sale.id and status not in ('paid', 'cancelled'))
    <> cardinality(p_installment_ids) then
    raise exception 'installments must be open and belong to the sale' using errcode = '22023';
  end if;

  insert into public.agreements (store_id, sale_id, original_cents, late_charges_cents, discount_cents, total_cents, entry_cents, installment_count, store_share_cents, note, created_by)
  values (v_sale.store_id, v_sale.id, 1, 0, 0, 1, 0, p_installment_count, 0, nullif(trim(p_note), ''), (select auth.uid()))
  returning id into v_agreement;

  for v_item in
    select i.id, i.status, i.amount_cents, i.due_on, r.before_cents, r.upto_cents
    from public.installments i cross join lateral private.installment_principal_range(i.id) r
    where i.id = any(p_installment_ids) order by i.installment_number
    for update of i
  loop
    insert into public.agreement_items (agreement_id, installment_id, previous_status, amount_cents, late_charges_cents, store_share_cents)
    values (v_agreement, v_item.id, v_item.status, v_item.amount_cents,
      private.late_charges_cents(v_item.amount_cents, v_item.due_on, v_charges_on),
      private.net_payout_cents(v_sale.id, v_sale.entry_cents + v_item.before_cents, v_sale.entry_cents + v_item.upto_cents));
    update public.installments set status = 'cancelled', agreement_id = v_agreement where id = v_item.id;
    update public.notification_jobs set status = 'cancelled', updated_at = now() where installment_id = v_item.id and status = 'scheduled';
  end loop;
  select sum(amount_cents), sum(late_charges_cents), sum(store_share_cents) into v_original, v_late, v_share
  from public.agreement_items where agreement_id = v_agreement;

  v_discount := round(v_late::numeric * p_discount_bps / 10000)::bigint;
  v_total := v_original + v_late - v_discount;
  if p_entry_cents >= v_total then raise exception 'entry must be lower than the total' using errcode = '22023'; end if;
  update public.agreements set original_cents = v_original, late_charges_cents = v_late, discount_cents = v_discount,
    total_cents = v_total, entry_cents = p_entry_cents, store_share_cents = v_share
  where id = v_agreement;

  v_offset := 0;
  if p_entry_cents > 0 then
    insert into public.agreement_installments (agreement_id, store_id, number, is_entry, due_on, amount_cents)
    values (v_agreement, v_sale.store_id, 1, true, v_today, p_entry_cents);
    v_offset := 1;
  end if;
  v_rest := v_total - p_entry_cents;
  v_part := v_rest / p_installment_count;
  v_remainder := v_rest - v_part * p_installment_count;
  insert into public.agreement_installments (agreement_id, store_id, number, due_on, amount_cents)
  select v_agreement, v_sale.store_id, v_offset + n,
    (p_first_due_on + make_interval(months => n - 1))::date,
    v_part + case when n <= v_remainder then 1 else 0 end
  from generate_series(1, p_installment_count) as s(n);

  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'agreement.created',
    jsonb_build_object('agreement_id', v_agreement, 'installments', cardinality(p_installment_ids), 'total_cents', v_total,
      'discount_cents', v_discount, 'store_share_cents', v_share));
  delete from public.sale_payment_creations where reservation_id=p_reservation_id;
  return v_agreement;
end;
$$;

create function public.confirm_agreement_proposal(p_id uuid,p_reservation_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_proposal public.agreement_proposals;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_proposal from public.agreement_proposals where id = p_id and status = 'accepted' for update;
  if not found then raise exception 'proposal not accepted' using errcode = '22023'; end if;
  perform public.create_agreement(v_proposal.sale_id, v_proposal.installment_ids, v_proposal.discount_bps, v_proposal.entry_cents,
    v_proposal.installment_count, greatest(v_proposal.first_due_on, (now() at time zone 'America/Sao_Paulo')::date),
    coalesce(v_proposal.note, 'Acordo aceito pelo cliente no app'), (v_proposal.created_at at time zone 'America/Sao_Paulo')::date,p_reservation_id);
  update public.agreement_proposals set status = 'done' where id = p_id;
end;
$$;

revoke all on function public.create_agreement(uuid,uuid[],integer,bigint,integer,date,text,date,uuid) from public,anon;
grant execute on function public.create_agreement(uuid,uuid[],integer,bigint,integer,date,text,date,uuid) to authenticated,service_role;
revoke all on function public.confirm_agreement_proposal(uuid,uuid) from public,anon;
grant execute on function public.confirm_agreement_proposal(uuid,uuid) to authenticated;
