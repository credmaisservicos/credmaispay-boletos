do $$
declare
  v_requester uuid:=gen_random_uuid();
  v_reviewer uuid:=gen_random_uuid();
  v_analyst uuid:=gen_random_uuid();
  v_store uuid;
  v_customer uuid;
  v_application uuid;
  v_sale uuid;
  v_ids uuid[]:=array['10000000-0000-4000-8000-000000004571','10000000-0000-4000-8000-000000004572','10000000-0000-4000-8000-000000004573']::uuid[];
  v_stores uuid[]:=array[]::uuid[];
  v_request_ids uuid[];
  v_items jsonb;
  v_claims jsonb:=jsonb_build_object('role','authenticated','aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
begin
  insert into auth.users(id,email)
  select id,id||'@example.invalid' from unnest(array[v_requester,v_reviewer,v_analyst]) id;
  insert into public.user_memberships(user_id,role,operator_role)
  values(v_requester,'operator','admin'),(v_reviewer,'operator','finance'),(v_analyst,'operator','analyst');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  select gen_random_uuid(),id,'verified','totp',now(),now() from unnest(array[v_requester,v_reviewer,v_analyst]) id;
  for i in 1..3 loop
    v_store:=gen_random_uuid();
    v_stores:=array_append(v_stores,v_store);
    insert into public.stores(id,slug,name,payout_method,payout_destination,payout_pix_key_type)
    values(v_store,'qa-advance-batch-'||v_store,'Unidade fictícia '||i,'pix','synthetic-destination-000'||i,'RANDOM');
    insert into public.customers(store_id,full_name,cpf,phone,email,created_by)
    values(v_store,'Cliente fictício','19100000146','','',v_requester) returning id into v_customer;
    insert into public.applications(store_id,customer_id,request_key,created_by,consent_at,
      proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on)
    values(v_store,v_customer,gen_random_uuid(),v_requester,now(),10000,0,1,10000,current_date+30) returning id into v_application;
    insert into public.sales(store_id,application_id,created_by,sale_amount_cents,entry_cents,installment_count,
      installment_cents,total_installments_cents,commission_rate_bps,commission_cents,payout_model)
    values(v_store,v_application,v_requester,10000,0,1,10000,10000,500,500,'advance') returning id into v_sale;
    insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents)
    values(v_store,v_sale,1,current_date+30,10000);
    insert into public.store_payouts(id,store_id,sale_id,source,amount_cents,gross_cents,commission_cents,status)
    values(v_ids[i],v_store,v_sale,'advance',9500,10000,500,'awaiting_approval');
  end loop;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_requester))::text,true);
  set local role authenticated;
  perform public.set_dual_approval_limit(0);
  for i in 1..2 loop
    if public.approve_store_advance(v_ids[i]) is distinct from 'awaiting_second' then raise exception 'first approval missing'; end if;
  end loop;
  if exists(select 1 from public.review_store_advance_batch(v_ids)) then raise exception 'requester can see own items in the batch'; end if;
  reset role;
  select array_agg(id order by object_id) into strict v_request_ids from private.dual_approvals where object_id=any(v_ids);
  v_items:=jsonb_build_array(jsonb_build_object('payout_id',v_ids[2],'approval_id',v_request_ids[2]),
    jsonb_build_object('payout_id',v_ids[1],'approval_id',v_request_ids[1]));

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_analyst))::text,true);
  set local role authenticated;
  begin
    perform public.review_store_advance_batch(v_ids);
    raise exception 'analyst read the batch review';
  exception when insufficient_privilege then null; end;
  begin
    perform public.approve_store_advance_batch(v_items);
    raise exception 'analyst approved a batch';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',(jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))-301))||jsonb_build_object('sub',v_reviewer))::text,true);
  begin
    perform public.approve_store_advance_batch(v_items);
    raise exception 'stale MFA approved a batch';
  exception when invalid_authorization_specification then null; end;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_reviewer))::text,true);
  if (select count(*) from public.review_store_advance_batch(v_ids))<>2 or not exists (
    select 1 from public.review_store_advance_batch(v_ids) r where r.payout_id=v_ids[1] and r.approval_id=v_request_ids[1]
      and r.store_id=v_stores[1] and r.store_name='Unidade fictícia 1' and r.amount_cents=9500
      and r.masked_destination='••••0001' and r.payout_method='pix'
  ) then raise exception 'review does not expose the exact pending items, or destination masking is wrong'; end if;
  begin
    perform public.approve_store_advance_batch(v_items || (v_items->0));
    raise exception 'duplicate payout accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.approve_store_advance_batch(v_items || v_items || v_items || (v_items->0));
    raise exception 'more than six items accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.approve_store_advance_batch(v_items || jsonb_build_object('payout_id',v_ids[3],'approval_id',gen_random_uuid()));
    raise exception 'the batch opened a new first approval';
  exception when sqlstate 'P0J18' then null; end;
  reset role;
  update public.store_payouts set amount_cents=9400,commission_cents=600 where id=v_ids[2];
  set local role authenticated;
  if exists(select 1 from public.review_store_advance_batch(v_ids) where payout_id=v_ids[2]) then
    raise exception 'changed amount remains eligible for batch review';
  end if;
  begin
    perform public.approve_store_advance_batch(v_items);
    raise exception 'the batch approved a different amount';
  exception when sqlstate 'P0J18' then null; end;
  reset role;
  update public.store_payouts set amount_cents=9500,commission_cents=500 where id=v_ids[2];
  update public.stores set payout_destination='changed-destination-0002' where id=v_stores[2];
  set local role authenticated;
  if exists(select 1 from public.review_store_advance_batch(v_ids) where payout_id=v_ids[2]) then
    raise exception 'changed destination remains eligible for batch review';
  end if;
  begin
    perform public.approve_store_advance_batch(v_items);
    raise exception 'the batch accepted a destination with the same masked suffix and a different hash';
  exception when sqlstate 'P0J18' then null; end;
  reset role;
  if exists(select 1 from public.store_payouts where id=any(v_ids) and (status<>'awaiting_approval' or approved_by is not null))
    or exists(select 1 from private.dual_approvals where object_id=any(v_ids) and (approved_at is not null or invalidated_at is not null))
    or exists(select 1 from public.audit_events where event_type='payout.advance_approved' and details->>'payout_id'=v_ids[1]::text)
    then raise exception 'failed batches must leave every item, first approval and audit unchanged'; end if;
  if exists(select 1 from private.dual_approvals where object_id=v_ids[3]) then raise exception 'a first approval was created accidentally'; end if;

  set local role authenticated;
  if public.approve_store_advance(v_ids[2]) is distinct from 'changed' then
    raise exception 'stale batch must keep the existing individual resolution available';
  end if;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_requester))::text,true);
  if public.approve_store_advance(v_ids[2]) is distinct from 'awaiting_second' then raise exception 'replacement approval missing'; end if;
  begin
    perform public.approve_store_advance_batch(v_items);
    raise exception 'requester approved their own batch';
  exception when sqlstate 'P0J18' then null; end;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_reviewer))::text,true);
  begin
    perform public.approve_store_advance_batch(v_items);
    raise exception 'an old request ID confirmed its replacement';
  exception when sqlstate 'P0J18' then null; end;

  select jsonb_agg(jsonb_build_object('payout_id',payout_id,'approval_id',approval_id)) into v_items
  from public.review_store_advance_batch(v_ids);
  if public.approve_store_advance_batch(v_items)<>2 then raise exception 'fresh second approval did not confirm both rows'; end if;
  reset role;
  if (select count(*) from public.store_payouts where id=any(v_ids) and status='pending' and approved_by=v_reviewer)<>2
    or (select count(*) from private.dual_approvals where object_id=any(v_ids) and approved_by=v_reviewer and requested_by=v_requester)<>2
    or (select count(*) from public.audit_events where actor_id=v_reviewer and event_type='payout.advance_approved'
      and (details->>'payout_id')::uuid=any(v_ids))<>2
    or not exists(select 1 from public.store_payouts where id=v_ids[3] and status='awaiting_approval')
    then raise exception 'the batch did not queue and audit exactly the reviewed items'; end if;
end $$;
