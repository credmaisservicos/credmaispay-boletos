create index dual_approved_advances_by_store on private.dual_approvals(store_id,object_id,approved_at desc)
  where action='advance' and approved_at is not null;

create function private.guard_dual_approved_destination()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if row(new.payout_method,new.payout_destination,new.payout_pix_key_type) is distinct from
    row(old.payout_method,old.payout_destination,old.payout_pix_key_type)
    and exists(select 1 from private.dual_approvals q join public.store_payouts p on p.id=q.object_id
      where q.action='advance' and q.store_id=old.id and q.approved_at is not null and p.status in ('pending','processing')) then
    raise exception 'an approved advance is awaiting or undergoing transfer' using errcode='P0D01';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_dual_approved_destination() from public,anon,authenticated,service_role;
create trigger guard_dual_approved_destination before update of payout_method,payout_destination,payout_pix_key_type on public.stores
  for each row execute function private.guard_dual_approved_destination();

create function private.recheck_retried_advance_approval()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_review private.dual_approvals; v_store public.stores; v_sha text;
begin
  if new.source<>'advance' then return new; end if;
  select * into v_review from private.dual_approvals where action='advance' and store_id=new.store_id
    and object_id=new.id and approved_at is not null order by approved_at desc,id desc limit 1;
  if not found then return new; end if;
  select * into strict v_store from public.stores where id=new.store_id for share;
  v_sha:=encode(extensions.digest(jsonb_build_object('sale_id',new.sale_id,'method',v_store.payout_method,
    'destination',v_store.payout_destination,'key_type',v_store.payout_pix_key_type)::text,'sha256'),'hex');
  if v_review.snapshot_sha256 is distinct from v_sha or v_review.amount_cents is distinct from new.amount_cents then
    new.status:='awaiting_approval';
    new.batch_id:=null;
    new.approved_by:=null;
    new.approved_at:=null;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(new.store_id,(select auth.uid()),'payout.advance_requires_new_approval',
      jsonb_build_object('payout_id',new.id,'previous_approval_id',v_review.id));
  end if;
  return new;
end;
$$;
revoke all on function private.recheck_retried_advance_approval() from public,anon,authenticated,service_role;
create trigger recheck_retried_advance_approval before update of status on public.store_payouts for each row
  when (old.status='failed' and new.status='pending') execute function private.recheck_retried_advance_approval();
