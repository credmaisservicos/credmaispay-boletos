CREATE OR REPLACE FUNCTION private.recheck_retried_advance_approval() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_review private.dual_approvals; v_store public.stores; v_sha text;
begin
  if new.source<>'advance' then return new; end if;
  if exists(select 1 from private.advance_destination_snapshots snap
    where snap.payout_id=new.id and snap.claimed_automatically) then
    new.status:='awaiting_approval';
    new.approved_by:=null;
    new.approved_at:=null;
    update private.advance_destination_snapshots set claimed_automatically=false where payout_id=new.id;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(new.store_id,(select auth.uid()),'payout.advance_requires_new_approval',
      jsonb_build_object('payout_id',new.id,'reason','automatic_transfer_failed'));
    return new;
  end if;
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
