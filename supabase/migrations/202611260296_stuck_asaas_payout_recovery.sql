create function private.stuck_payout_snapshot(p_payout_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'store_id',p.store_id,'batch_id',b.id,'amount_cents',coalesce(b.amount_cents,p.amount_cents),
    'started_at',coalesce(b.processing_started_at,p.processing_started_at),
    'provider_id',coalesce(b.provider_transfer_id,p.provider_transfer_id),
    'reference',(case when b.id is null then 'repasse-'||p.id else 'repasse-lote-'||b.id end)
      ||case when coalesce(b.key_generation,p.key_generation)>0 then '-r'||coalesce(b.key_generation,p.key_generation) else '' end)
  from public.store_payouts p left join public.store_payout_batches b on b.id=p.batch_id and b.store_id=p.store_id
  where p.id=p_payout_id and p.status='processing'
    and (p.batch_id is null or b.status='processing')
    and coalesce(b.processing_started_at,p.processing_started_at)<=now()-interval '1 hour';
$$;
revoke all on function private.stuck_payout_snapshot(uuid) from public,anon,authenticated;

create function public.inspect_stuck_asaas_payout(p_payout_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  return private.stuck_payout_snapshot(p_payout_id);
end;
$$;
revoke all on function public.inspect_stuck_asaas_payout(uuid) from public,anon;
grant execute on function public.inspect_stuck_asaas_payout(uuid) to authenticated;

create function public.reconcile_stuck_asaas_payout(p_payout_id uuid,p_operation uuid,p_creator uuid,
  p_started_at timestamptz,p_environment text,p_remote_id text,p_outcome text,p_actor uuid,p_note text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_snapshot jsonb;
  v_batch_id uuid;
  v_op public.asaas_operations;
  v_transfer text;
  v_error text;
  v_event text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if not exists(select 1 from public.user_memberships m where m.user_id=p_actor and m.active
      and m.role='operator' and m.operator_role in ('admin','finance')) then
    raise exception 'finance required' using errcode='42501';
  end if;
  if p_outcome is null or p_outcome not in ('absent','processing','completed','failed')
    or p_note is null or length(btrim(p_note)) not between 3 and 300
    or (p_outcome='absent' and p_remote_id is not null)
    or (p_outcome<>'absent' and coalesce(p_remote_id,'') !~ '^[A-Za-z0-9_-]{1,100}$') then
    raise exception 'invalid transfer confirmation' using errcode='22023';
  end if;

  v_snapshot:=private.stuck_payout_snapshot(p_payout_id);
  if v_snapshot is null then return 'changed'; end if;
  v_batch_id:=(v_snapshot->>'batch_id')::uuid;
  if v_batch_id is not null then perform 1 from public.store_payout_batches where id=v_batch_id for update; end if;
  perform 1 from public.store_payouts where id=p_payout_id and batch_id is not distinct from v_batch_id for update;
  if not found then return 'changed'; end if;
  v_snapshot:=private.stuck_payout_snapshot(p_payout_id);
  if v_snapshot is null or (v_snapshot->>'started_at')::timestamptz is distinct from p_started_at then return 'changed'; end if;

  select * into v_op from public.asaas_operations where id=p_operation and creator=p_creator
    and store_id=(v_snapshot->>'store_id')::uuid and amount_cents=(v_snapshot->>'amount_cents')::bigint
    and environment=p_environment and kind='transfer' and target_reference=v_snapshot->>'reference'
    and state in ('uncertain','created')
  for update;
  if not found then return 'changed'; end if;

  if p_outcome='absent' then
    if v_op.state<>'uncertain' or v_op.remote_id is not null or v_snapshot->>'provider_id' is not null
      or v_op.updated_at>now()-interval '1 hour' then return 'changed'; end if;
    update public.asaas_operations set state='closed',updated_at=now() where id=v_op.id;
    v_error:='asaas_transfer_absence_confirmed';
    if v_batch_id is null then
      perform public.finish_store_payout(p_payout_id,'failed',null,v_error);
      update public.store_payouts set key_generation=key_generation+1 where id=p_payout_id;
    else
      perform public.finish_store_payout_batch(v_batch_id,'failed',null,v_error);
      update public.store_payout_batches set key_generation=key_generation+1 where id=v_batch_id;
    end if;
    v_event:='payout.transfer_absence_confirmed';
  else
    v_transfer:='asaas:'||p_environment||':'||p_remote_id;
    if (v_op.remote_id is not null and v_op.remote_id<>p_remote_id)
      or (v_snapshot->>'provider_id' is not null and v_snapshot->>'provider_id'<>v_transfer) then return 'changed'; end if;
    update public.asaas_operations set state='created',remote_id=p_remote_id,updated_at=now() where id=v_op.id;
    v_error:=case when p_outcome='failed' then 'asaas_transfer_failed' end;
    if v_batch_id is null then
      perform public.finish_store_payout(p_payout_id,p_outcome,v_transfer,v_error);
    else
      perform public.finish_store_payout_batch(v_batch_id,p_outcome,v_transfer,v_error);
    end if;
    if p_outcome in ('completed','failed') then delete from public.pending_payout_events where transfer_id=v_transfer; end if;
    v_event:='payout.transfer_linked';
  end if;

  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_op.store_id,p_actor,v_event,jsonb_build_object('payout_id',p_payout_id,'batch_id',v_batch_id,
    'operation_id',v_op.id,'transfer_id',v_transfer,'outcome',p_outcome,'note',btrim(p_note)));
  return p_outcome;
end;
$$;
revoke all on function public.reconcile_stuck_asaas_payout(uuid,uuid,uuid,timestamptz,text,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.reconcile_stuck_asaas_payout(uuid,uuid,uuid,timestamptz,text,text,text,uuid,text) to service_role;

create or replace function public.retry_store_payout(p_payout_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.store_payouts;
  v_batch public.store_payout_batches;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_payout from public.store_payouts where id = p_payout_id for update;
  if not found or v_payout.status not in ('failed', 'processing') then
    raise exception 'payout cannot be retried' using errcode = '22023';
  end if;
  if v_payout.batch_id is not null then
    select * into v_batch from public.store_payout_batches where id = v_payout.batch_id for update;
    if v_batch.status = 'processing' then
      update public.store_payout_batches set status = 'pending', last_error_code = null where id = v_batch.id;
      perform private.apply_payout_batch_status(v_batch.id);
    elsif v_batch.status = 'failed' then
      update public.store_payouts
      set batch_id = null, status = 'pending', last_error_code = null, key_generation = key_generation + 1
      where id = v_payout.id;
    else
      raise exception 'payout cannot be retried' using errcode = '22023';
    end if;
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (v_payout.store_id, (select auth.uid()), 'payout.retry_requested',
      jsonb_build_object('payout_id', v_payout.id, 'previous_status', v_payout.status, 'batch_id', v_batch.id, 'batch_status', v_batch.status));
    return;
  end if;
  update public.store_payouts
  set status = 'pending', last_error_code = null,
      key_generation = key_generation + case when v_payout.status = 'failed'
        and v_payout.last_error_code is distinct from 'asaas_transfer_absence_confirmed' then 1 else 0 end
  where id = v_payout.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_payout.store_id, (select auth.uid()), 'payout.retry_requested', jsonb_build_object('payout_id', v_payout.id, 'previous_status', v_payout.status));
end;
$$;
