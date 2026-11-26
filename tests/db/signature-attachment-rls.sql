-- Run after all migrations in the isolated Supabase test database; the runner rolls this fixture back.
do $$declare k text; begin
  for k in select unnest(array[
    'store_a','store_b','seller','other_seller','cashier','owner_b','operator','branch_seller','branch_cashier',
    'customer_a','customer_b','customer_cancelled','customer_new','customer_cashier','customer_store_b','customer_branch',
    'app_a','app_b','app_cancelled','app_new','app_cashier','app_b_new','app_cancelled_new','app_store_b','app_b_upload','app_branch','app_branch_cashier','app_operator_upload',
    'sale_a','sale_b','sale_cancelled','sale_new','sale_cashier','sale_b_new','sale_cancelled_new','sale_store_b','sale_b_upload','sale_branch','sale_branch_cashier','sale_operator_upload','attachment'
  ]) loop perform set_config('qa.sig.'||k, gen_random_uuid()::text, true); end loop;
end$$;

insert into auth.users(id,email) values
  (current_setting('qa.sig.seller')::uuid,'sig-seller@example.invalid'),
  (current_setting('qa.sig.other_seller')::uuid,'sig-other@example.invalid'),
  (current_setting('qa.sig.cashier')::uuid,'sig-cashier@example.invalid'),
  (current_setting('qa.sig.branch_seller')::uuid,'sig-branch-seller@example.invalid'),
  (current_setting('qa.sig.branch_cashier')::uuid,'sig-branch-cashier@example.invalid'),
  (current_setting('qa.sig.owner_b')::uuid,'sig-owner-b@example.invalid'),
  (current_setting('qa.sig.operator')::uuid,'sig-operator@example.invalid');
insert into public.stores(id,name,slug,staff_sees_own_only) values
  (current_setting('qa.sig.store_a')::uuid,'Signature A','signature-a-'||current_setting('qa.sig.store_a'),true),
  (current_setting('qa.sig.store_b')::uuid,'Signature B','signature-b-'||current_setting('qa.sig.store_b'),true);
insert into public.user_memberships(user_id,store_id,role,staff_profile,operator_role) values
  (current_setting('qa.sig.seller')::uuid,current_setting('qa.sig.store_a')::uuid,'store_staff','vendedor',null),
  (current_setting('qa.sig.other_seller')::uuid,current_setting('qa.sig.store_a')::uuid,'store_staff','vendedor',null),
  (current_setting('qa.sig.cashier')::uuid,current_setting('qa.sig.store_a')::uuid,'store_staff','caixa',null),
  (current_setting('qa.sig.branch_seller')::uuid,current_setting('qa.sig.store_a')::uuid,'store_staff','vendedor',null),
  (current_setting('qa.sig.branch_cashier')::uuid,current_setting('qa.sig.store_a')::uuid,'store_staff','caixa',null),
  (current_setting('qa.sig.owner_b')::uuid,current_setting('qa.sig.store_b')::uuid,'store_admin',null,null),
  (current_setting('qa.sig.operator')::uuid,null,'operator',null,'admin');
insert into public.store_branch_access(user_id,store_id,role,staff_profile) values
  (current_setting('qa.sig.branch_seller')::uuid,current_setting('qa.sig.store_b')::uuid,'store_staff','vendedor'),
  (current_setting('qa.sig.branch_cashier')::uuid,current_setting('qa.sig.store_b')::uuid,'store_staff','caixa');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
  (current_setting('qa.sig.customer_a')::uuid,current_setting('qa.sig.store_a')::uuid,'Signature seller','19100000146','','',current_setting('qa.sig.seller')::uuid),
  (current_setting('qa.sig.customer_b')::uuid,current_setting('qa.sig.store_a')::uuid,'Signature other seller','19100000272','','',current_setting('qa.sig.other_seller')::uuid),
  (current_setting('qa.sig.customer_cancelled')::uuid,current_setting('qa.sig.store_a')::uuid,'Signature cancelled','19100000398','','',current_setting('qa.sig.seller')::uuid),
  (current_setting('qa.sig.customer_new')::uuid,current_setting('qa.sig.store_a')::uuid,'Signature new','19100000479','','',current_setting('qa.sig.seller')::uuid),
  (current_setting('qa.sig.customer_cashier')::uuid,current_setting('qa.sig.store_a')::uuid,'Signature cashier','19100000550','','',current_setting('qa.sig.cashier')::uuid),
  (current_setting('qa.sig.customer_store_b')::uuid,current_setting('qa.sig.store_b')::uuid,'Signature B','19100000631','','',current_setting('qa.sig.owner_b')::uuid),
  (current_setting('qa.sig.customer_branch')::uuid,current_setting('qa.sig.store_b')::uuid,'Signature branch seller','19100000712','','',current_setting('qa.sig.branch_seller')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at) values
  (current_setting('qa.sig.app_a')::uuid,gen_random_uuid(),current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.customer_a')::uuid,10000,0,1,10000,current_date,current_setting('qa.sig.seller')::uuid,now()),
  (current_setting('qa.sig.app_b')::uuid,gen_random_uuid(),current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.customer_b')::uuid,10000,0,1,10000,current_date,current_setting('qa.sig.other_seller')::uuid,now()),
  (current_setting('qa.sig.app_cancelled')::uuid,gen_random_uuid(),current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.customer_cancelled')::uuid,10000,0,1,10000,current_date,current_setting('qa.sig.seller')::uuid,now()),
  (current_setting('qa.sig.app_new')::uuid,gen_random_uuid(),current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.customer_new')::uuid,10000,0,1,10000,current_date,current_setting('qa.sig.seller')::uuid,now()),
  (current_setting('qa.sig.app_cashier')::uuid,gen_random_uuid(),current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.customer_cashier')::uuid,10000,0,1,10000,current_date,current_setting('qa.sig.cashier')::uuid,now()),
  (current_setting('qa.sig.app_b_new')::uuid,gen_random_uuid(),current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.customer_b')::uuid,10000,0,1,10000,current_date,current_setting('qa.sig.other_seller')::uuid,now()),
  (current_setting('qa.sig.app_cancelled_new')::uuid,gen_random_uuid(),current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.customer_cancelled')::uuid,10000,0,1,10000,current_date,current_setting('qa.sig.seller')::uuid,now()),
  (current_setting('qa.sig.app_store_b')::uuid,gen_random_uuid(),current_setting('qa.sig.store_b')::uuid,current_setting('qa.sig.customer_store_b')::uuid,10000,0,1,10000,current_date,current_setting('qa.sig.owner_b')::uuid,now()),
  (current_setting('qa.sig.app_b_upload')::uuid,gen_random_uuid(),current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.customer_b')::uuid,10000,0,1,10000,current_date,current_setting('qa.sig.other_seller')::uuid,now()),
  (current_setting('qa.sig.app_branch')::uuid,gen_random_uuid(),current_setting('qa.sig.store_b')::uuid,current_setting('qa.sig.customer_branch')::uuid,10000,0,1,10000,current_date,current_setting('qa.sig.branch_seller')::uuid,now()),
  (current_setting('qa.sig.app_branch_cashier')::uuid,gen_random_uuid(),current_setting('qa.sig.store_b')::uuid,current_setting('qa.sig.customer_store_b')::uuid,10000,0,1,10000,current_date,current_setting('qa.sig.branch_cashier')::uuid,now()),
  (current_setting('qa.sig.app_operator_upload')::uuid,gen_random_uuid(),current_setting('qa.sig.store_b')::uuid,current_setting('qa.sig.customer_store_b')::uuid,10000,0,1,10000,current_date,current_setting('qa.sig.owner_b')::uuid,now());
insert into public.sales(id,store_id,application_id,status,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by) values
  (current_setting('qa.sig.sale_a')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.app_a')::uuid,'active',10000,0,1,10000,10000,current_setting('qa.sig.seller')::uuid),
  (current_setting('qa.sig.sale_b')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.app_b')::uuid,'active',10000,0,1,10000,10000,current_setting('qa.sig.other_seller')::uuid),
  (current_setting('qa.sig.sale_cancelled')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.app_cancelled')::uuid,'cancelled',10000,0,1,10000,10000,current_setting('qa.sig.seller')::uuid),
  (current_setting('qa.sig.sale_new')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.app_new')::uuid,'active',10000,0,1,10000,10000,current_setting('qa.sig.seller')::uuid),
  (current_setting('qa.sig.sale_cashier')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.app_cashier')::uuid,'active',10000,0,1,10000,10000,current_setting('qa.sig.cashier')::uuid),
  (current_setting('qa.sig.sale_b_new')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.app_b_new')::uuid,'active',10000,0,1,10000,10000,current_setting('qa.sig.other_seller')::uuid),
  (current_setting('qa.sig.sale_cancelled_new')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.app_cancelled_new')::uuid,'cancelled',10000,0,1,10000,10000,current_setting('qa.sig.seller')::uuid),
  (current_setting('qa.sig.sale_store_b')::uuid,current_setting('qa.sig.store_b')::uuid,current_setting('qa.sig.app_store_b')::uuid,'active',10000,0,1,10000,10000,current_setting('qa.sig.owner_b')::uuid),
  (current_setting('qa.sig.sale_b_upload')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.app_b_upload')::uuid,'active',10000,0,1,10000,10000,current_setting('qa.sig.other_seller')::uuid),
  (current_setting('qa.sig.sale_branch')::uuid,current_setting('qa.sig.store_b')::uuid,current_setting('qa.sig.app_branch')::uuid,'active',10000,0,1,10000,10000,current_setting('qa.sig.branch_seller')::uuid),
  (current_setting('qa.sig.sale_branch_cashier')::uuid,current_setting('qa.sig.store_b')::uuid,current_setting('qa.sig.app_branch_cashier')::uuid,'active',10000,0,1,10000,10000,current_setting('qa.sig.branch_cashier')::uuid),
  (current_setting('qa.sig.sale_operator_upload')::uuid,current_setting('qa.sig.store_b')::uuid,current_setting('qa.sig.app_operator_upload')::uuid,'active',10000,0,1,10000,10000,current_setting('qa.sig.owner_b')::uuid);

insert into storage.objects(bucket_id,name) values
  ('counter-signatures',current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_a')||'.png'),
  ('counter-signatures',current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_b')||'.png'),
  ('counter-signatures',current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_cancelled')||'.png'),
  ('counter-signatures',current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_cancelled_new')||'.png'),
  ('counter-signatures',current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_store_b')||'.png'),
  ('counter-signatures',current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_b_new')||'.png'),
  ('customer-attachments','requests/'||current_setting('qa.sig.attachment')||'/evidence.pdf');
insert into public.sale_signatures(sale_id,store_id,object_path,signer_name,created_by) values
  (current_setting('qa.sig.sale_a')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_a')||'.png','Cliente vendedor',current_setting('qa.sig.seller')::uuid),
  (current_setting('qa.sig.sale_b')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_b')||'.png','Cliente outro vendedor',current_setting('qa.sig.other_seller')::uuid),
  (current_setting('qa.sig.sale_cancelled')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_cancelled')||'.png','Cliente venda cancelada',current_setting('qa.sig.seller')::uuid),
  (current_setting('qa.sig.sale_store_b')::uuid,current_setting('qa.sig.store_b')::uuid,current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_store_b')||'.png','Cliente loja B',current_setting('qa.sig.owner_b')::uuid);

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.sig.seller'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.sig.store_a'))::text,true);
set local role authenticated;
-- seller cannot read another seller's signature
do $$begin
  if exists(select 1 from public.sale_signatures where sale_id=current_setting('qa.sig.sale_b')::uuid) then raise exception 'seller cannot read another seller''s signature'; end if;
  if exists(select 1 from storage.objects where bucket_id='counter-signatures' and name=current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_b')||'.png') then raise exception 'seller cannot read another seller''s counter signature'; end if;
  if exists(select 1 from public.sale_signatures where sale_id=current_setting('qa.sig.sale_store_b')::uuid) then raise exception 'seller cannot read another store''s signature'; end if;
  if not exists(select 1 from public.sale_signatures where sale_id=current_setting('qa.sig.sale_a')::uuid)
    or not exists(select 1 from public.sale_signatures where sale_id=current_setting('qa.sig.sale_cancelled')::uuid) then raise exception 'seller lost access to own sale signature evidence'; end if;
end$$;

-- Seller can upload and register only a visible, non-cancelled sale in the active unit.
insert into storage.objects(bucket_id,name) values
  ('counter-signatures',current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_new')||'.png');
insert into public.sale_signatures(sale_id,store_id,object_path,signer_name,created_by) values
  (current_setting('qa.sig.sale_new')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_new')||'.png','Cliente venda nova',current_setting('qa.sig.seller')::uuid);

-- seller cannot insert another seller's signature
do $$declare denied boolean:=false; begin
  begin insert into public.sale_signatures(sale_id,store_id,object_path,signer_name,created_by)
    values(current_setting('qa.sig.sale_b_new')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_b_new')||'.png','Cliente não visível',current_setting('qa.sig.seller')::uuid);
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'seller inserted a signature for another seller''s sale'; end if;
end$$;

-- seller cannot upload another seller's signature
do $$declare denied boolean:=false; begin
  begin insert into storage.objects(bucket_id,name)
    values('counter-signatures',current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_b_upload')||'.png');
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'seller uploaded another seller''s signature'; end if;
end$$;

-- seller cannot sign a cancelled sale
do $$declare denied boolean:=false; begin
  begin insert into storage.objects(bucket_id,name) values('counter-signatures',current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_cancelled_new')||'.png');
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'seller uploaded a signature for a cancelled sale'; end if;
end$$;
reset role;
-- The object already exists from the initial fixture seed; only test the row-level registration guard here.
set local role authenticated;
-- seller cannot add a signature row for a cancelled sale
do $$declare denied boolean:=false; begin
  begin insert into public.sale_signatures(sale_id,store_id,object_path,signer_name,created_by)
    values(current_setting('qa.sig.sale_cancelled_new')::uuid,current_setting('qa.sig.store_a')::uuid,current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_cancelled_new')||'.png','Cliente venda cancelada',current_setting('qa.sig.seller')::uuid);
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'seller added a signature row for a cancelled sale'; end if;
end$$;
reset role;

-- Staff without vender must not read signatures, even when the unit lets staff see every sale.
update public.stores set staff_sees_own_only=false where id=current_setting('qa.sig.store_a')::uuid;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.sig.cashier'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
  if (select private.store_can('vender')) then raise exception 'cashier fixture unexpectedly has vender'; end if;
  if exists(select 1 from public.sale_signatures where sale_id=current_setting('qa.sig.sale_b')::uuid) then raise exception 'cashier without vender read another seller signature'; end if;
  if exists(select 1 from storage.objects where bucket_id='counter-signatures' and name=current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_b')||'.png') then raise exception 'cashier without vender read another seller counter signature'; end if;
end$$;
-- cashier cannot upload a counter signature
do $$declare denied boolean:=false; begin
  begin insert into storage.objects(bucket_id,name) values('counter-signatures',current_setting('qa.sig.store_a')||'/'||current_setting('qa.sig.sale_cashier')||'.png');
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'cashier without vender uploaded a counter signature'; end if;
end$$;
reset role;
update public.stores set staff_sees_own_only=true where id=current_setting('qa.sig.store_a')::uuid;

-- branch seller uploads own signature without active-unit header
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.sig.branch_seller'),'role','authenticated')::text,true);
select set_config('request.headers','{}',true);
set local role authenticated;
do $$begin
  if (select private.unit_role(current_setting('qa.sig.store_b'))) is distinct from 'store_staff' then raise exception 'branch seller lost access to unit B'; end if;
end$$;
insert into storage.objects(bucket_id,name) values
  ('counter-signatures',current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_branch')||'.png');
do $$begin
  if not exists(select 1 from storage.objects where bucket_id='counter-signatures' and name=current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_branch')||'.png') then raise exception 'branch seller cannot read own signature without active-unit header'; end if;
  if exists(select 1 from storage.objects where bucket_id='counter-signatures' and name=current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_store_b')||'.png') then raise exception 'branch seller read another seller signature with no active-unit header'; end if;
end$$;
-- branch seller cannot upload another seller's signature with no active-unit header
do $$declare denied boolean:=false; begin
  begin insert into storage.objects(bucket_id,name)
    values('counter-signatures',current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_store_b')||'.png');
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'branch seller uploaded another seller''s signature with no active-unit header'; end if;
end$$;
-- branch seller cannot register signature without matching active unit
do $$declare denied boolean:=false; begin
  begin insert into public.sale_signatures(sale_id,store_id,object_path,signer_name,created_by)
    values(current_setting('qa.sig.sale_branch')::uuid,current_setting('qa.sig.store_b')::uuid,
      current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_branch')||'.png','Cliente filial',current_setting('qa.sig.branch_seller')::uuid);
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'branch seller registered signature without matching active unit'; end if;
end$$;
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.sig.store_b'))::text,true);
-- branch seller registers signature after selecting matching active unit
insert into public.sale_signatures(sale_id,store_id,object_path,signer_name,created_by) values
  (current_setting('qa.sig.sale_branch')::uuid,current_setting('qa.sig.store_b')::uuid,
    current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_branch')||'.png','Cliente filial',current_setting('qa.sig.branch_seller')::uuid);
do $$begin
  if not exists(select 1 from public.sale_signatures where sale_id=current_setting('qa.sig.sale_branch')::uuid) then raise exception 'branch seller could not register signature in the matching active unit'; end if;
end$$;
reset role;

-- Branch access must retain the same per-unit capability check even without x-active-store.
update public.stores set staff_sees_own_only=false where id=current_setting('qa.sig.store_b')::uuid;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.sig.branch_cashier'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.sig.store_b'))::text,true);
set local role authenticated;
do $$begin
  if not (select private.unit_sale_signature_visible(current_setting('qa.sig.store_b'),current_setting('qa.sig.sale_branch_cashier'))) then
    raise exception 'branch cashier sale visibility fixture is invalid';
  end if;
  if (select private.unit_can(current_setting('qa.sig.store_b'),'vender')) then raise exception 'branch cashier gained vender capability'; end if;
  if exists(select 1 from public.sale_signatures where sale_id=current_setting('qa.sig.sale_store_b')::uuid) then raise exception 'branch cashier without vender read another unit seller signature'; end if;
end$$;
select set_config('request.headers','{}',true);
do $$begin
  if exists(select 1 from storage.objects where bucket_id='counter-signatures' and name=current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_store_b')||'.png') then raise exception 'branch cashier without vender read another unit seller counter signature'; end if;
end$$;
do $$declare denied boolean:=false; begin
  begin insert into storage.objects(bucket_id,name)
    values('counter-signatures',current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_branch_cashier')||'.png');
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'branch cashier without vender uploaded a counter signature'; end if;
end$$;
reset role;
update public.stores set staff_sees_own_only=true where id=current_setting('qa.sig.store_b')::uuid;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.sig.operator'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
-- authorized operator can read counter signatures across stores
do $$begin
  if not exists(select 1 from public.sale_signatures where sale_id=current_setting('qa.sig.sale_b')::uuid) then raise exception 'operator lost authorized signature access'; end if;
  if not exists(select 1 from public.sale_signatures where sale_id=current_setting('qa.sig.sale_store_b')::uuid) then raise exception 'authorized operator can read counter signatures across stores'; end if;
  if not exists(select 1 from public.sale_signatures where sale_id=current_setting('qa.sig.sale_branch')::uuid) then raise exception 'operator cannot read branch signature across stores'; end if;
  if not exists(select 1 from storage.objects where bucket_id='counter-signatures' and name=current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_store_b')||'.png') then raise exception 'operator lost Storage signature access'; end if;
  if not exists(select 1 from storage.objects where bucket_id='counter-signatures' and name=current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_branch')||'.png') then raise exception 'operator lost cross-store branch signature read'; end if;
  -- operator cannot directly read customer attachment
  if exists(select 1 from storage.objects where bucket_id='customer-attachments' and name='requests/'||current_setting('qa.sig.attachment')||'/evidence.pdf') then raise exception 'operator directly read a customer attachment'; end if;
end$$;
-- operator cannot upload counter signatures
do $$declare denied boolean:=false; begin
  begin insert into storage.objects(bucket_id,name)
    values('counter-signatures',current_setting('qa.sig.store_b')||'/'||current_setting('qa.sig.sale_operator_upload')||'.png');
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'operator uploaded a counter signature'; end if;
end$$;
reset role;

do $$begin
  if coalesce((select public from storage.buckets where id='customer-attachments'),true) then raise exception 'customer attachments bucket must remain private'; end if;
end$$;
