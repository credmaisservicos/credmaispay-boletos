alter table private.dual_approvals add column review_details jsonb not null default '{}'::jsonb;
drop function private.review_dual_approval(text,uuid,uuid,bigint,jsonb);

create function private.review_dual_approval(p_action text,p_object uuid,p_store uuid,p_amount bigint,p_snapshot jsonb,
  p_request_id uuid default null)
returns text language plpgsql set search_path='' as $$
declare
  v_limit bigint;
  v_pending private.dual_approvals;
  v_actor uuid:=(select auth.uid());
  v_sha text:=encode(extensions.digest(p_snapshot::text,'sha256'),'hex');
begin
  select * into v_pending from private.dual_approvals where action=p_action and object_id=p_object
    and approved_at is null and invalidated_at is null for update;
  if p_request_id is not null and v_pending.id is distinct from p_request_id then return 'changed'; end if;
  if v_pending.id is null then
    select dual_approval_limit_cents into strict v_limit from public.platform_settings where singleton for share;
    if (v_limit is null or p_amount<=v_limit) and not exists(
      select 1 from private.dual_approvals where action=p_action and object_id=p_object
    ) then return 'approved'; end if;
    insert into private.dual_approvals(action,object_id,store_id,amount_cents,snapshot_sha256,requested_by,review_details)
    values(p_action,p_object,p_store,p_amount,v_sha,v_actor,
      case when p_action in ('installment_loss','store_fee_manual') then p_snapshot else '{}'::jsonb end)
    returning * into v_pending;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(p_store,v_actor,'finance.dual_approval_requested',
      jsonb_build_object('request_id',v_pending.id,'action',p_action,'object_id',p_object,'amount_cents',p_amount));
    return 'awaiting_second';
  end if;
  if p_action in ('installment_loss','store_fee_manual') and p_request_id is null then return 'awaiting_second'; end if;
  if v_pending.requested_by=v_actor and p_action<>'advance' then return 'own_request'; end if;
  if v_pending.snapshot_sha256 is distinct from v_sha or v_pending.amount_cents is distinct from p_amount
    or v_pending.store_id is distinct from p_store
    or not exists(select 1 from public.user_memberships where user_id=v_pending.requested_by
      and active and role='operator' and operator_role in ('admin','finance')) then
    update private.dual_approvals set invalidated_at=now() where id=v_pending.id;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(p_store,v_actor,'finance.dual_approval_invalidated',
      jsonb_build_object('request_id',v_pending.id,'action',p_action,'object_id',p_object));
    return 'changed';
  end if;
  if v_pending.requested_by=v_actor then return 'own_request'; end if;
  update private.dual_approvals set approved_by=v_actor,approved_at=now() where id=v_pending.id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store,v_actor,'finance.dual_approval_confirmed',
    jsonb_build_object('request_id',v_pending.id,'requested_by',v_pending.requested_by,'action',p_action,
      'object_id',p_object,'amount_cents',p_amount));
  return 'approved';
end;
$$;
revoke all on function private.review_dual_approval(text,uuid,uuid,bigint,jsonb,uuid) from public,anon,authenticated,service_role;

create function public.pending_ledger_approvals(p_page integer default 0)
returns table(id uuid,action text,object_id uuid,store_id uuid,store_name text,amount_cents bigint,requested_at timestamptz,
  requested_by_me boolean,review_details jsonb)
language sql stable security definer set search_path='' as $$
  select q.id,q.action,q.object_id,q.store_id,s.name,q.amount_cents,q.requested_at,
    q.requested_by=(select auth.uid()),q.review_details
  from private.dual_approvals q join public.stores s on s.id=q.store_id
  where (select private.operator_can('finance')) and q.approved_at is null and q.invalidated_at is null and (
    (q.action='installment_loss' and exists(select 1 from public.installments i
      where i.id=q.object_id and i.status not in ('paid','cancelled') and i.written_off_at is null))
    or (q.action='store_fee_manual' and exists(select 1 from public.store_fees f where f.id=q.object_id and f.status='open'))
  )
  order by q.requested_at,q.id limit 41 offset least(greatest(coalesce(p_page,0),0),100000)*40;
$$;
revoke all on function public.pending_ledger_approvals(integer) from public,anon,authenticated,service_role;
grant execute on function public.pending_ledger_approvals(integer) to authenticated;

drop function public.write_off_installment(uuid,text);
drop function public.mark_store_fee_paid(uuid,date,text);


create function public.write_off_installment(p_installment_id uuid, p_reason text,p_request_id uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_review text; v_installment public.installments; v_application_id uuid; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status in ('paid', 'cancelled') or v_installment.written_off_at is not null then raise exception 'installment closed or already written off' using errcode = '22023'; end if;
  if v_installment.due_on > v_today - 90 then raise exception 'installment must be 90 days overdue' using errcode = '22023'; end if;
  select application_id into v_application_id from public.sales where id = v_installment.sale_id;
  v_review:=private.review_dual_approval('installment_loss',v_installment.id,v_installment.store_id,v_installment.amount_cents,
    jsonb_build_object('reason',trim(p_reason),'due_on',v_installment.due_on,
      'application_id',v_application_id,'installment_number',v_installment.installment_number),p_request_id);
  if v_review<>'approved' then return v_review; end if;
  update public.installments set written_off_at = now(), write_off_reason = trim(p_reason) where id = v_installment.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, (select auth.uid()), 'installment.written_off',
    jsonb_build_object('reason', trim(p_reason), 'installment_id', v_installment.id, 'installment_number', v_installment.installment_number, 'amount_cents', v_installment.amount_cents));
  return 'approved';
end $$;

create function public.mark_store_fee_paid(p_fee_id uuid, p_paid_on date, p_note text default null,p_request_id uuid default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_review text;
  v_fee public.store_fees;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found or v_fee.status <> 'open' then raise exception 'fee not open' using errcode = '22023'; end if;
  v_review:=private.review_dual_approval('store_fee_manual',v_fee.id,v_fee.store_id,v_fee.amount_cents,
    jsonb_build_object('paid_on',p_paid_on,'note',nullif(trim(p_note),''),'reference_month',v_fee.reference_month,'kind',v_fee.kind),p_request_id);
  if v_review<>'approved' then return v_review; end if;
  update public.store_fees
  set status = 'paid', paid_at = (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', paid_method = 'manual', note = nullif(trim(p_note), '')
  where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.paid_manual', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month, 'paid_on', p_paid_on, 'note', nullif(trim(p_note), '')));
  return 'approved';
end;
$$;

revoke all on function public.write_off_installment(uuid,text,uuid),public.mark_store_fee_paid(uuid,date,text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.write_off_installment(uuid,text,uuid),public.mark_store_fee_paid(uuid,date,text,uuid) to authenticated;
notify pgrst,'reload schema';
