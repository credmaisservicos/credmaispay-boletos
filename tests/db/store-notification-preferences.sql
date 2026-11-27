select set_config('qa.notice.a',gen_random_uuid()::text,true);
select set_config('qa.notice.b',gen_random_uuid()::text,true);
select set_config('qa.notice.owner',gen_random_uuid()::text,true);
select set_config('qa.notice.peer',gen_random_uuid()::text,true);
select set_config('qa.notice.staff',gen_random_uuid()::text,true);
select set_config('qa.notice.operator',gen_random_uuid()::text,true);
insert into auth.users(id,email) values
  (current_setting('qa.notice.owner')::uuid,'notice-owner@example.invalid'),
  (current_setting('qa.notice.peer')::uuid,'notice-peer@example.invalid'),
  (current_setting('qa.notice.staff')::uuid,'notice-staff@example.invalid'),
  (current_setting('qa.notice.operator')::uuid,'notice-operator@example.invalid');
insert into public.stores(id,name,slug,active) values
  (current_setting('qa.notice.a')::uuid,'Synthetic notice unit A','notice-pref-'||current_setting('qa.notice.a'),true),
  (current_setting('qa.notice.b')::uuid,'Synthetic notice unit B','notice-pref-'||current_setting('qa.notice.b'),true);
insert into public.user_memberships(user_id,store_id,role,staff_profile) values
  (current_setting('qa.notice.owner')::uuid,current_setting('qa.notice.a')::uuid,'store_admin',null),
  (current_setting('qa.notice.peer')::uuid,current_setting('qa.notice.a')::uuid,'store_admin',null),
  (current_setting('qa.notice.staff')::uuid,current_setting('qa.notice.a')::uuid,'store_staff','vendedor');
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.notice.operator')::uuid,'operator','admin');
insert into public.store_branch_access(user_id,store_id,role) values(current_setting('qa.notice.owner')::uuid,current_setting('qa.notice.b')::uuid,'store_admin');
insert into public.user_notifications(user_id,store_id,event_type) values(current_setting('qa.notice.owner')::uuid,current_setting('qa.notice.a')::uuid,'fee.block_warning');

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.notice.owner'),'aal','aal2')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.notice.a'))::text,true);
set local role authenticated;
do $$
declare v_unit uuid:=current_setting('qa.notice.a')::uuid;
begin
  if exists(select 1 from public.store_notification_preferences()) then raise exception 'legacy delivery defaults changed'; end if;
  perform public.set_store_notification_preference(v_unit,'monthly_summary','email',false);
  perform public.set_store_notification_preference(v_unit,'setup_block_warning','email',false);
  perform public.set_store_notification_preference(v_unit,'setup_block_warning','email',false);
  perform public.set_store_notification_preference(v_unit,'credit_approved','push',false);
  if (select count(*) from public.store_notification_preferences())<>3 then raise exception 'multiple notices / retry did not persist'; end if;
  if not exists(select 1 from public.user_notifications where event_type='fee.block_warning' and store_id=v_unit) then raise exception 'inbox notice was removed'; end if;
  begin
    perform public.set_store_notification_preference(v_unit,'fee.tariff_scheduled','email',false);
    raise exception 'mandatory notice could be disabled';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.set_store_notification_preference(v_unit,'credit_approved','whatsapp',false);
    raise exception 'unsupported channel was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.set_store_notification_preference(current_setting('qa.notice.b')::uuid,'monthly_summary','email',false);
    raise exception 'stale unit form saved against another active unit';
  exception when insufficient_privilege then null; end;
  begin
    perform public.store_notification_recipients(v_unit,'credit_approved','push',array[(select auth.uid())]);
    raise exception 'member can enumerate recipient preferences';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.notice.b'))::text,true);
do $$begin
  if exists(select 1 from public.store_notification_preferences()) then raise exception 'current account preference leaked to branch'; end if;
  perform public.set_store_notification_preference(current_setting('qa.notice.b')::uuid,'credit_rejected','push',false);
end $$;

select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.notice.a'))::text,true);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.notice.peer'),'aal','aal2')::text,true);
do $$begin
  if exists(select 1 from public.store_notification_preferences()) then raise exception 'other account preference leaked in unit'; end if;
end $$;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.notice.staff'),'aal','aal2')::text,true);
do $$begin
  begin
    perform public.set_store_notification_preference(current_setting('qa.notice.a')::uuid,'setup_block_warning','email',false);
    raise exception 'staff was shown the store-admin-only channel';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

insert into public.operational_deliveries(kind,delivery_key,store_id,scope,report_month,status,retry_after) values
  ('monthly','notice-qa-store',current_setting('qa.notice.a')::uuid,'store:'||current_setting('qa.notice.a'),'2044-06-01','pending',now()-interval '2 days'),
  ('monthly','notice-qa-operator',null,'operator','2044-06-01','pending',now()-interval '1 day');
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
declare v_unit uuid:=current_setting('qa.notice.a')::uuid; v_branch uuid:=current_setting('qa.notice.b')::uuid;
  v_owner uuid:=current_setting('qa.notice.owner')::uuid; v_peer uuid:=current_setting('qa.notice.peer')::uuid; v_batch jsonb;
begin
  if public.store_notification_recipients(v_unit,'credit_approved','push',array[v_owner,v_peer]) is distinct from array[v_peer]
    or public.store_notification_recipients(v_unit,'credit_rejected','push',array[v_owner]) is distinct from array[v_owner]
    or public.store_notification_recipients(v_branch,'credit_rejected','push',array[v_owner]) is distinct from array[]::uuid[] then
    raise exception 'push preferences crossed an event, account or unit';
  end if;
  if public.store_notification_recipients(v_unit,'setup_block_warning','email',array[v_owner,v_peer]) is distinct from array[v_peer]
    or public.store_notification_recipients(v_unit,'setup_block_warning','push',array[v_owner]) is distinct from array[v_owner] then
    raise exception 'e-mail preference affected push';
  end if;
  select jsonb_object_agg(coalesce(c.payload->>'store_id','operator'),c.payload->'emails') into v_batch
    from public.claim_monthly_report_batch(null,2) c;
  if v_batch->v_unit::text is distinct from '["notice-peer@example.invalid"]'::jsonb or v_batch->'operator' is distinct from '["notice-operator@example.invalid"]'::jsonb then
    raise exception 'monthly claim did not preserve legacy or operator recipients: %',v_batch;
  end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.notice.owner'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  perform public.set_store_notification_preference(current_setting('qa.notice.a')::uuid,'credit_approved','push',true);
  if exists(select 1 from public.store_notification_preferences() where kind='credit_approved') then raise exception 're-enabled push still paused'; end if;
end $$;
reset role;
