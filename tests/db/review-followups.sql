-- requires: payment-capacity.sql
-- Unit links in team RPCs and notifications, the definer cancel helper and append-only capacity snapshots.
do $$declare k text; begin
  for k in select unnest(array['owner','staffa','linked','sa','sb','app','cust']) loop
    perform set_config('qa.rf.' || k, gen_random_uuid()::text, true);
  end loop;
end$$;
insert into auth.users(id,email) select current_setting('qa.rf.'||k)::uuid, current_setting('qa.rf.'||k)||'@example.invalid'
  from unnest(array['owner','staffa','linked']) k;
insert into public.stores(id,name,slug,billing_start_on) values
 (current_setting('qa.rf.sa')::uuid,'Unidade A RF','rf-a-'||current_setting('qa.rf.sa'),current_date+30),
 (current_setting('qa.rf.sb')::uuid,'Unidade B RF','rf-b-'||current_setting('qa.rf.sb'),current_date+30);
insert into public.user_memberships(user_id,store_id,role,staff_profile) values
 (current_setting('qa.rf.owner')::uuid,current_setting('qa.rf.sa')::uuid,'store_admin',null),
 (current_setting('qa.rf.staffa')::uuid,current_setting('qa.rf.sa')::uuid,'store_staff','vendedor'),
 (current_setting('qa.rf.linked')::uuid,current_setting('qa.rf.sa')::uuid,'store_staff','vendedor');
-- Unit B has no direct member: the owner administers it and a seller of A works there through links.
insert into public.store_branch_access(user_id,store_id,role,staff_profile) values
 (current_setting('qa.rf.owner')::uuid,current_setting('qa.rf.sb')::uuid,'store_admin',null),
 (current_setting('qa.rf.linked')::uuid,current_setting('qa.rf.sb')::uuid,'store_staff','vendedor');

do $$begin
  if (select array_agg(user_id order by user_id) from private.unit_people(current_setting('qa.rf.sb')::uuid, array['store_admin']))
     is distinct from array[current_setting('qa.rf.owner')::uuid] then raise exception 'linked admin is not part of the unit admins'; end if;
  if (select count(*) from private.unit_people(current_setting('qa.rf.sb')::uuid, array['store_admin','store_staff'])) <> 2 then
    raise exception 'unit team misses the linked seller';
  end if;
  if (select count(*) from private.unit_people(current_setting('qa.rf.sa')::uuid, array['store_admin','store_staff'])) <> 3 then
    raise exception 'direct team of the first unit changed';
  end if;
end$$;

-- A notice without application addressed to the linked admin: no second copy for them, none for the linked seller.
insert into public.user_notifications(user_id,store_id,event_type,href,details)
values (current_setting('qa.rf.owner')::uuid,current_setting('qa.rf.sb')::uuid,'preapproval.expiring','/loja','{}');
do $$begin
  if (select count(*) from public.user_notifications where store_id=current_setting('qa.rf.sb')::uuid and event_type='preapproval.expiring'
      and user_id=current_setting('qa.rf.owner')::uuid) <> 1 then raise exception 'unit copy duplicated a NULL-application notification'; end if;
  if (select count(*) from public.user_notifications where store_id=current_setting('qa.rf.sb')::uuid and event_type='preapproval.expiring'
      and user_id=current_setting('qa.rf.linked')::uuid) <> 0 then raise exception 'admin notice was copied to the linked seller'; end if;
end$$;
-- A notice addressed to the seller of the unit still reaches the linked admin.
insert into public.user_notifications(user_id,store_id,event_type,href,details)
values (current_setting('qa.rf.linked')::uuid,current_setting('qa.rf.sb')::uuid,'preapproval.expiring','/loja','{}');
do $$begin
  if (select count(*) from public.user_notifications where store_id=current_setting('qa.rf.sb')::uuid and event_type='preapproval.expiring'
      and user_id=current_setting('qa.rf.owner')::uuid) <> 2 then raise exception 'linked admin missed the seller notice'; end if;
end$$;

-- Setup fee warning of a unit whose admin only has a link.
do $$declare v_days integer; v_start date; v_count integer; begin
  select setup_block_days into v_days from public.platform_settings where singleton;
  v_start := current_date + 4 - v_days;
  insert into public.store_fees(store_id,kind,reference_month,amount_cents,due_on,created_at)
  values (current_setting('qa.rf.sb')::uuid,'setup',date_trunc('month',v_start)::date,9990,v_start,v_start::timestamp at time zone 'America/Sao_Paulo');
  perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
  perform public.claim_store_fee_warnings();
  select count(*) into v_count from public.user_notifications where store_id=current_setting('qa.rf.sb')::uuid and event_type='fee.block_warning'
    and user_id=current_setting('qa.rf.owner')::uuid;
  if v_count <> 1 then raise exception 'linked admin got % fee warnings instead of one', v_count; end if;
  if exists (select 1 from public.user_notifications where store_id=current_setting('qa.rf.sb')::uuid and event_type='fee.block_warning'
    and user_id=current_setting('qa.rf.linked')::uuid) then raise exception 'admin-only fee warning reached the linked seller'; end if;
  perform set_config('request.jwt.claims','',true);
end$$;

-- The admin of unit B lists the linked seller and can hand a request to them.
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
 (current_setting('qa.rf.cust')::uuid,current_setting('qa.rf.sb')::uuid,'Cliente RF','39053344705','','',current_setting('qa.rf.owner')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values (current_setting('qa.rf.app')::uuid,gen_random_uuid(),current_setting('qa.rf.sb')::uuid,current_setting('qa.rf.cust')::uuid,1000,0,1,1000,current_date+30,current_setting('qa.rf.owner')::uuid,now());
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.rf.owner'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.rf.sb'))::text,true);
set local role authenticated;
do $$begin
  if (select private.current_store_id()) is distinct from current_setting('qa.rf.sb')::uuid then raise exception 'unit B is not active'; end if;
  if not exists (select 1 from public.store_member_access(current_setting('qa.rf.sb')::uuid) where user_id=current_setting('qa.rf.linked')::uuid) then
    raise exception 'team access list misses the linked seller';
  end if;
  if not exists (select 1 from public.store_member_emails(current_setting('qa.rf.sb')::uuid) where user_id=current_setting('qa.rf.linked')::uuid) then
    raise exception 'team e-mails miss the linked seller';
  end if;
  if exists (select 1 from public.store_member_emails(current_setting('qa.rf.sb')::uuid) where user_id=current_setting('qa.rf.staffa')::uuid) then
    raise exception 'team e-mails of unit B list a seller of unit A only';
  end if;
  perform public.transfer_application(current_setting('qa.rf.app')::uuid, current_setting('qa.rf.linked')::uuid);
  begin
    perform public.transfer_application(current_setting('qa.rf.app')::uuid, current_setting('qa.rf.staffa')::uuid);
    raise exception 'request handed to someone outside unit B';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform private.sale_cancel_blocker(gen_random_uuid());
    raise exception 'authenticated user ran the definer cancel helper';
  exception when insufficient_privilege then null;
  end;
end$$;
reset role;
do $$begin
  if (select created_by from public.applications where id=current_setting('qa.rf.app')::uuid) is distinct from current_setting('qa.rf.linked')::uuid then
    raise exception 'transfer to the linked seller was not saved';
  end if;
end$$;

-- Capacity snapshots from the prerequisite cannot be edited or deleted directly.
do $$begin
  begin update public.application_capacity_snapshots set status='ready' where application_id=current_setting('qa.cap.app')::uuid;
    raise exception 'capacity snapshot updated';
  exception when object_not_in_prerequisite_state then null; end;
  begin delete from public.application_capacity_snapshots where application_id=current_setting('qa.cap.app')::uuid;
    raise exception 'capacity snapshot deleted directly';
  exception when object_not_in_prerequisite_state then null; end;
end$$;

-- Renegotiation counts a store-received entry as the store's debt, never the customer's.
do $$begin
  if pg_get_functiondef('public.customer_renegotiation(text,uuid,bigint,integer,bigint,boolean,bigint)'::regprocedure)
     not like '%entry_charge_method is distinct from ''store_pix''%' then raise exception 'renegotiation still counts the store pix entry'; end if;
end$$;
