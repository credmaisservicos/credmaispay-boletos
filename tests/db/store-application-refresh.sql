-- requires: store-network-overview.sql

select set_config('qa.net.staff',gen_random_uuid()::text,true);
select set_config('qa.net.staff_application',gen_random_uuid()::text,true);
insert into auth.users(id,email) values (current_setting('qa.net.staff')::uuid,'live-staff@example.invalid');
insert into public.user_memberships(user_id,store_id,role,staff_profile)
values(current_setting('qa.net.staff')::uuid,current_setting('qa.net.root')::uuid,'store_staff','vendedor');
insert into public.store_branch_access(user_id,store_id,role,staff_profile,staff_permissions)
values(current_setting('qa.net.staff')::uuid,current_setting('qa.net.branch')::uuid,'store_staff','vendedor',
  '{"propostas_ler":true,"propostas_unidade":false}');
insert into public.store_application_refresh(store_id) values(current_setting('qa.net.other')::uuid);

-- The write trigger refreshes the existing scope marker and the author's marker on a branch change.
insert into public.applications(id,store_id,customer_id,request_key,status,proposed_sale_amount_cents,
  proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at,created_at)
select current_setting('qa.net.staff_application')::uuid,store_id,customer_id,gen_random_uuid(),'draft',
  proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,
  current_setting('qa.net.staff')::uuid,consent_at,created_at
from public.applications where id=current_setting('qa.net.legacy_application')::uuid;

do $$
declare v_store uuid:=current_setting('qa.net.branch')::uuid; v_marker uuid; v_before timestamptz;
begin
  select id,changed_at into v_marker,v_before from public.store_application_refresh where store_id=v_store and staff_user_id is null;
  update public.applications set updated_at=clock_timestamp() where id=current_setting('qa.net.staff_application')::uuid;
  if v_before is null or (select changed_at from public.store_application_refresh where id=v_marker)<=v_before
    or (select count(*) from public.store_application_refresh where store_id=v_store)<>3 then
    raise exception 'branch or author invalidation missing, stale or duplicated';
  end if;
  if not exists(select 1 from pg_catalog.pg_publication_tables where pubname='supabase_realtime'
    and schemaname='public' and tablename='store_application_refresh') then
    raise exception 'the marker is not in the Realtime publication';
  end if;
  if (select relreplident from pg_catalog.pg_class where oid='public.store_application_refresh'::regclass) is distinct from 'd'
    or has_table_privilege('anon','public.store_application_refresh','SELECT') then
    raise exception 'the stream exposes more than the random id for deletes or allows anonymous reads';
  end if;
end;
$$;

-- JWT as used by Realtime without the app's x-active-store header.
select set_config('request.headers','{}',true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.owner'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_store uuid:=current_setting('qa.net.branch')::uuid;
begin
  if not exists(select 1 from public.store_application_refresh where store_id=v_store and staff_user_id is null)
    or exists(select 1 from public.store_application_refresh where store_id=current_setting('qa.net.other')::uuid)
    or exists(select 1 from public.applications where store_id=v_store) then
    raise exception 'marker access ignored the branch relationship or widened application RLS';
  end if;
  begin
    insert into public.store_application_refresh(store_id) values(v_store);
    raise exception 'the browser can emit a forged marker';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.net.staff'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_store uuid:=current_setting('qa.net.branch')::uuid;
begin
  if (select count(*) from public.store_application_refresh where store_id=v_store)<>1
    or (select staff_user_id from public.store_application_refresh where store_id=v_store) is distinct from auth.uid() then
    raise exception 'staff with own-only access saw someone else''s event or missed their own';
  end if;
end;
$$;
reset role;

delete from public.store_branch_access where user_id=current_setting('qa.net.staff')::uuid and store_id=current_setting('qa.net.branch')::uuid;
set local role authenticated;
do $$
begin
  if exists(select 1 from public.store_application_refresh where store_id=current_setting('qa.net.branch')::uuid) then
    raise exception 'revoked staff still receives changes';
  end if;
end;
$$;
reset role;
