-- requires: dual-advance-approval.sql
do $$
declare
  v_payout public.store_payouts;
  v_request private.dual_approvals;
  v_claims jsonb:=jsonb_build_object('role','authenticated','aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
begin
  select p.* into strict v_payout from public.store_payouts p join public.stores s on s.id=p.store_id
    where s.segment='pneus' and p.amount_cents=95000 and p.source='advance';
  select * into strict v_request from private.dual_approvals where object_id=v_payout.id and approved_at is not null;
  begin
    update public.stores set payout_destination='synthetic-key-0003' where id=v_payout.store_id;
    raise exception 'the creditor destination was changed after the second approval';
  exception when sqlstate 'P0D01' then null; end;
  update public.store_payouts set status='failed',last_error_code='definitive_failure' where id=v_payout.id;
  update public.stores set payout_destination='synthetic-key-0003' where id=v_payout.store_id;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_request.approved_by))::text,true);
  set local role authenticated;
  perform public.set_dual_approval_limit(null);
  perform public.retry_store_payout(v_payout.id);
  if not exists(select 1 from public.store_payouts where id=v_payout.id and status='awaiting_approval' and approved_by is null) then
    raise exception 'retry could send money to a different destination under the previous approval';
  end if;
  if public.approve_store_advance(v_payout.id) is distinct from 'awaiting_second' then
    raise exception 'a replacement destination was cleared without a second approval';
  end if;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_request.requested_by))::text,true);
  if public.approve_store_advance(v_payout.id) is distinct from 'approved' then raise exception 'fresh confirmation did not apply'; end if;
  reset role;
end;
$$;
