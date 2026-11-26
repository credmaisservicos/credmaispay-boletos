-- requires: automotive-store-segments.sql
do $$
declare
  v_payout public.store_payouts;
  v_requester uuid:=gen_random_uuid();
  v_reviewer uuid:=gen_random_uuid();
  v_claims jsonb:=jsonb_build_object('role','authenticated','aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
begin
  select p.* into strict v_payout from public.store_payouts p join public.stores s on s.id=p.store_id
    where s.segment='pneus' and p.amount_cents=95000 and p.source='advance';
  update public.store_payouts set status='awaiting_approval',approved_at=null,approved_by=null where id=v_payout.id;
  update public.stores set payout_method='pix',payout_destination='synthetic-key-0001',payout_pix_key_type='RANDOM'
    where id=v_payout.store_id;
  insert into auth.users(id,email) values(v_requester,v_requester||'@example.invalid'),(v_reviewer,v_reviewer||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_requester,'operator','admin'),(v_reviewer,'operator','finance');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
    values(gen_random_uuid(),v_requester,'verified','totp',now(),now()),(gen_random_uuid(),v_reviewer,'verified','totp',now(),now());

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_requester))::text,true);
  set local role authenticated;
  perform public.set_dual_approval_limit(94999);
  if public.approve_store_advance(v_payout.id) is distinct from 'awaiting_second' then
    raise exception 'the threshold did not require a second approval';
  end if;
  if public.approve_store_advance(v_payout.id) is distinct from 'own_request' then
    raise exception 'the requester confirmed their own advance';
  end if;
  if (select status from public.store_payouts where id=v_payout.id) is distinct from 'awaiting_approval' then
    raise exception 'the payout worker can claim a singly approved advance';
  end if;
  if (select requested_by from public.pending_advance_approvals(array[v_payout.id])) is distinct from v_requester then
    raise exception 'the finance queue is missing the first approval';
  end if;
  -- A change to the global rule must not bypass requests that were already recorded.
  perform public.set_dual_approval_limit(null);
  if public.approve_store_advance(v_payout.id) is distinct from 'own_request' then
    raise exception 'the requester bypassed an existing request by changing the threshold';
  end if;
  perform public.set_dual_approval_limit(94999);
  reset role;
  update public.stores set payout_destination='synthetic-key-0002' where id=v_payout.store_id;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_reviewer))::text,true);
  set local role authenticated;
  if public.approve_store_advance(v_payout.id) is distinct from 'changed' then
    raise exception 'the second approval accepted a different payout destination';
  end if;
  begin
    perform public.set_dual_approval_limit(null);
    raise exception 'a finance operator changed the approval limit';
  exception when insufficient_privilege then null; end;
  if public.approve_store_advance(v_payout.id) is distinct from 'awaiting_second' then
    raise exception 'changed details cannot start a fresh request';
  end if;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_requester))::text,true);
  if public.approve_store_advance(v_payout.id) is distinct from 'approved' then
    raise exception 'a different financial operator could not approve the unchanged advance';
  end if;
  reset role;
  if not exists(select 1 from public.store_payouts where id=v_payout.id and status='pending' and approved_by=v_requester) then
    raise exception 'the worker did not receive the fully approved advance';
  end if;
  if not exists(select 1 from private.dual_approvals where object_id=v_payout.id and requested_by=v_reviewer and approved_by=v_requester) then
    raise exception 'the ledger did not preserve both actors';
  end if;
end;
$$;
