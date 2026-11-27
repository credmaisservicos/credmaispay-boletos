alter table public.sale_payment_creations add column writeoff_approval_id uuid references private.dual_approvals(id);
alter table private.dual_approvals add column applied_at timestamptz check(applied_at is null or approved_at is not null);

create function private.manual_payment_snapshot(p_claim public.sale_payment_creations,p_paid_on date,p_received_cents bigint,p_note text)
returns jsonb language plpgsql set search_path='' as $$
declare
  v_sale public.sales;
  v_kind text;
  v_object uuid;
  v_amount bigint;
  v_max bigint;
  v_due date;
  v_number integer;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 or length(coalesce(p_note,''))>300 then
    raise exception 'invalid manual payment date or note' using errcode='22023';
  end if;
  select * into v_sale from public.sales where id=p_claim.sale_id and status='active' for update;
  if not found then raise exception 'sale unavailable' using errcode='22023'; end if;

  if p_claim.installment_id is not null then
    v_kind:='installment'; v_object:=p_claim.installment_id;
    select i.amount_cents,i.due_on,i.installment_number into v_amount,v_due,v_number from public.installments i
    where i.id=v_object and i.sale_id=v_sale.id and i.status not in ('paid','cancelled') and i.agreement_id is null for update;
  elsif p_claim.agreement_installment_id is not null then
    v_kind:='agreement_installment'; v_object:=p_claim.agreement_installment_id;
    select i.amount_cents,i.due_on,i.number into v_amount,v_due,v_number from public.agreement_installments i
    join public.agreements a on a.id=i.agreement_id and a.sale_id=v_sale.id and a.status='active'
    where i.id=v_object and i.status='open' for update of i,a;
  else
    v_kind:='entry'; v_object:=v_sale.id;
    if v_sale.entry_status='pending' and p_received_cents is null then v_amount:=v_sale.entry_cents; end if;
  end if;
  if v_amount is null or v_amount<=0 then raise exception 'manual payment unavailable' using errcode='22023'; end if;
  v_max:=v_amount+case when v_due is not null then private.late_charges_cents(v_sale.id,v_amount,v_due,p_paid_on) else 0 end;
  if p_received_cents is not null and p_received_cents not between v_amount and v_max then
    raise exception 'manual payment amount out of range' using errcode='22023';
  end if;
  return jsonb_build_object('kind',v_kind,'object_id',v_object,'sale_id',v_sale.id,'application_id',v_sale.application_id,
    'paid_on',p_paid_on,'note',nullif(trim(p_note),''),'received_cents',p_received_cents,'amount_cents',coalesce(p_received_cents,v_max),
    'nominal_cents',v_amount,'due_on',v_due,'installment_number',v_number,'maximum_cents',v_max);
end;
$$;

create function public.authorize_manual_payment_writeoff(p_reservation_id uuid,p_paid_on date,p_received_cents bigint,
  p_note text,p_request_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
  v_claim public.sale_payment_creations;
  v_approval private.dual_approvals;
  v_sale_id uuid;
  v_store_id uuid;
  v_object uuid;
  v_snapshot jsonb;
  v_amount bigint;
  v_result text;
  v_actor uuid:=(select auth.uid());
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select sale_id into v_sale_id from public.sale_payment_creations where reservation_id=p_reservation_id;
  select store_id into v_store_id from public.sales where id=v_sale_id for update;
  select * into v_claim from public.sale_payment_creations where reservation_id=p_reservation_id and sale_id=v_sale_id
    and kind='manual_writeoff' and expires_at>now() and writeoff_authorized_by is null and not writeoff_ready for update;
  if not found then raise exception 'write-off reservation unavailable' using errcode='22023'; end if;
  v_snapshot:=private.manual_payment_snapshot(v_claim,p_paid_on,p_received_cents,p_note);
  v_object:=(v_snapshot->>'object_id')::uuid;
  v_amount:=(v_snapshot->>'amount_cents')::bigint;

  if p_request_id is null and exists(select 1 from private.dual_approvals q
    where q.action='manual_payment' and q.object_id=v_object and q.approved_at is null and q.invalidated_at is null) then
    return 'awaiting_second';
  end if;
  select * into v_approval from private.dual_approvals where id=p_request_id and action='manual_payment'
    and object_id=v_object and invalidated_at is null and applied_at is null for update;
  if v_approval.approved_at is not null then
    if v_approval.approved_by is distinct from v_actor or v_approval.review_details is distinct from v_snapshot
      or not exists(select 1 from public.user_memberships m where m.user_id=v_approval.requested_by and m.active
        and m.role='operator' and m.operator_role in ('admin','finance')) then return 'changed'; end if;
  else
    v_result:=private.review_dual_approval('manual_payment',v_object,v_store_id,v_amount,v_snapshot,p_request_id);
    if v_result='awaiting_second' then
      update private.dual_approvals set review_details=v_snapshot
      where action='manual_payment' and object_id=v_object and requested_by=v_actor
        and approved_at is null and invalidated_at is null;
    end if;
    if v_result<>'approved' then return v_result; end if;
  end if;
  update public.sale_payment_creations set writeoff_authorized_by=v_actor,writeoff_paid_on=p_paid_on,
    writeoff_received_cents=p_received_cents,writeoff_approval_id=p_request_id where reservation_id=p_reservation_id;
  return 'authorized';
end;
$$;

create or replace function public.authorize_manual_payment_writeoff(p_reservation_id uuid,p_paid_on date,p_received_cents bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
  if public.authorize_manual_payment_writeoff(p_reservation_id,p_paid_on,p_received_cents,null,null)<>'authorized' then
    raise exception 'independent approval required' using errcode='28000';
  end if;
end;
$$;

alter function public.mark_installment_paid(uuid,date,text,bigint,uuid) set schema private;
alter function private.mark_installment_paid(uuid,date,text,bigint,uuid) rename to mark_installment_paid_before_dual;
alter function public.mark_entry_paid(uuid,date,text,uuid) set schema private;
alter function private.mark_entry_paid(uuid,date,text,uuid) rename to mark_entry_paid_before_dual;
alter function public.mark_agreement_installment_paid(uuid,date,text,bigint,uuid) set schema private;
alter function private.mark_agreement_installment_paid(uuid,date,text,bigint,uuid) rename to mark_agreement_installment_paid_before_dual;
revoke all on function private.mark_installment_paid_before_dual(uuid,date,text,bigint,uuid),
  private.mark_entry_paid_before_dual(uuid,date,text,uuid),private.mark_agreement_installment_paid_before_dual(uuid,date,text,bigint,uuid)
  from public,anon,authenticated,service_role;

create function private.record_manual_payment(p_kind text,p_id uuid,p_paid_on date,p_note text,p_received_cents bigint,p_reservation uuid)
returns void language plpgsql set search_path='' as $$
declare
  v_claim public.sale_payment_creations;
  v_approval private.dual_approvals;
  v_snapshot jsonb;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not private.manual_writeoff_authorized(p_reservation,p_kind,p_id,p_paid_on,p_received_cents) then
    raise exception 'write-off authorization required' using errcode='28000';
  end if;
  select * into v_claim from public.sale_payment_creations where reservation_id=p_reservation;
  if v_claim.writeoff_approval_id is not null then
    if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
    v_snapshot:=private.manual_payment_snapshot(v_claim,p_paid_on,p_received_cents,p_note);
    select * into v_approval from private.dual_approvals where id=v_claim.writeoff_approval_id
      and action='manual_payment' and object_id=p_id and approved_by=(select auth.uid()) and applied_at is null for update;
    if not found or v_approval.review_details is distinct from v_snapshot then
      raise exception 'approved receipt changed' using errcode='22023';
    end if;
  end if;
  case p_kind
    when 'installment' then perform private.mark_installment_paid_before_dual(p_id,p_paid_on,p_note,p_received_cents,p_reservation);
    when 'entry' then perform private.mark_entry_paid_before_dual(p_id,p_paid_on,p_note,p_reservation);
    when 'agreement_installment' then perform private.mark_agreement_installment_paid_before_dual(p_id,p_paid_on,p_note,p_received_cents,p_reservation);
    else raise exception 'invalid manual payment target' using errcode='22023';
  end case;
  if v_approval.id is not null then
    update private.dual_approvals set applied_at=now() where id=v_approval.id;
    insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
    values(v_approval.store_id,(v_snapshot->>'application_id')::uuid,(select auth.uid()),'finance.manual_payment_applied',
      jsonb_build_object('request_id',v_approval.id,'requested_by',v_approval.requested_by,'object_id',p_id,
        'kind',p_kind,'amount_cents',v_approval.amount_cents));
  end if;
end;
$$;

create function public.mark_installment_paid(p_installment_id uuid,p_paid_on date,p_note text,p_received_cents bigint,p_reservation_id uuid)
returns void language sql security definer set search_path='' as $$
  select private.record_manual_payment('installment',p_installment_id,p_paid_on,p_note,p_received_cents,p_reservation_id);
$$;
create function public.mark_entry_paid(p_sale_id uuid,p_paid_on date,p_note text,p_reservation_id uuid)
returns void language sql security definer set search_path='' as $$
  select private.record_manual_payment('entry',p_sale_id,p_paid_on,p_note,null,p_reservation_id);
$$;
create function public.mark_agreement_installment_paid(p_id uuid,p_paid_on date,p_note text default null,p_received_cents bigint default null,p_reservation_id uuid default null)
returns void language sql security definer set search_path='' as $$
  select private.record_manual_payment('agreement_installment',p_id,p_paid_on,p_note,p_received_cents,p_reservation_id);
$$;

create or replace function public.pending_ledger_approvals(p_page integer default 0)
returns table(id uuid,action text,object_id uuid,store_id uuid,store_name text,amount_cents bigint,requested_at timestamptz,
  requested_by_me boolean,review_details jsonb)
language sql stable security definer set search_path='' as $$
  select q.id,q.action,q.object_id,q.store_id,s.name,q.amount_cents,q.requested_at,
    q.requested_by=(select auth.uid()),q.review_details||
      case when q.action='manual_payment' then jsonb_build_object('approved',q.approved_at is not null) else '{}'::jsonb end
  from private.dual_approvals q join public.stores s on s.id=q.store_id
  where (select private.operator_can('finance')) and q.invalidated_at is null and (
    (q.approved_at is null and (
      (q.action='installment_loss' and exists(select 1 from public.installments i
        where i.id=q.object_id and i.status not in ('paid','cancelled') and i.written_off_at is null))
      or (q.action='store_fee_manual' and exists(select 1 from public.store_fees f where f.id=q.object_id and f.status='open'))
    ))
    or (q.action='manual_payment' and q.applied_at is null and (q.approved_at is null or q.approved_by=(select auth.uid()))
      and exists(select 1 from public.sales v where v.id=(q.review_details->>'sale_id')::uuid and v.status='active')
      and case q.review_details->>'kind'
        when 'installment' then exists(select 1 from public.installments i where i.id=q.object_id and i.status not in ('paid','cancelled') and i.agreement_id is null)
        when 'entry' then exists(select 1 from public.sales v where v.id=q.object_id and v.entry_status='pending')
        when 'agreement_installment' then exists(select 1 from public.agreement_installments i join public.agreements a
          on a.id=i.agreement_id and a.status='active' where i.id=q.object_id and i.status='open')
        else false end)
  )
  order by q.requested_at,q.id limit 41 offset least(greatest(coalesce(p_page,0),0),100000)*40;
$$;

create function public.manual_payment_approval(p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select q.review_details from private.dual_approvals q
  where (select private.operator_can('finance')) and (select private.recent_mfa(300)) and q.id=p_id
    and q.action='manual_payment' and q.requested_by<>(select auth.uid()) and q.invalidated_at is null and q.applied_at is null
    and (q.approved_by is null or q.approved_by=(select auth.uid()));
$$;

revoke all on function private.manual_payment_snapshot(public.sale_payment_creations,date,bigint,text),
  private.record_manual_payment(text,uuid,date,text,bigint,uuid) from public,anon,authenticated,service_role;
revoke all on function public.authorize_manual_payment_writeoff(uuid,date,bigint,text,uuid),public.manual_payment_approval(uuid),
  public.mark_installment_paid(uuid,date,text,bigint,uuid),public.mark_entry_paid(uuid,date,text,uuid),
  public.mark_agreement_installment_paid(uuid,date,text,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.authorize_manual_payment_writeoff(uuid,date,bigint,text,uuid),public.manual_payment_approval(uuid),
  public.mark_installment_paid(uuid,date,text,bigint,uuid),public.mark_entry_paid(uuid,date,text,uuid),
  public.mark_agreement_installment_paid(uuid,date,text,bigint,uuid) to authenticated;
notify pgrst,'reload schema';
