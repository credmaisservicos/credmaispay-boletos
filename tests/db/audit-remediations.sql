-- Run after migration 206 inside one transaction; scripts/run-sql-tests.sh rolls back.
-- These cases deliberately use two active units and authenticated claims.
do $$begin
  perform set_config('qa.audit.store_a', gen_random_uuid()::text, true);
  perform set_config('qa.audit.store_b', gen_random_uuid()::text, true);
  perform set_config('qa.audit.owner', gen_random_uuid()::text, true);
  perform set_config('qa.audit.staff', gen_random_uuid()::text, true);
  perform set_config('qa.audit.other_staff', gen_random_uuid()::text, true);
  perform set_config('qa.audit.no_vender', gen_random_uuid()::text, true);
  perform set_config('qa.audit.app_b', gen_random_uuid()::text, true);
  perform set_config('qa.audit.app_invisible', gen_random_uuid()::text, true);
  perform set_config('qa.audit.app_no_vender', gen_random_uuid()::text, true);
  perform set_config('qa.audit.app_submitted', gen_random_uuid()::text, true);
  perform set_config('qa.audit.customer', gen_random_uuid()::text, true);
end$$;

-- Fixture setup is intentionally explicit; this suite must be run only in isolated Supabase.
insert into auth.users(id,email) values
  (current_setting('qa.audit.owner')::uuid, 'audit-owner@example.invalid'),
  (current_setting('qa.audit.staff')::uuid, 'audit-staff@example.invalid'),
  (current_setting('qa.audit.other_staff')::uuid, 'audit-other-staff@example.invalid'),
  (current_setting('qa.audit.no_vender')::uuid, 'audit-no-vender@example.invalid');
insert into public.stores(id,name,slug,staff_sees_own_only) values
  (current_setting('qa.audit.store_a')::uuid,'Audit A','audit-a-'||current_setting('qa.audit.store_a'),true),
  (current_setting('qa.audit.store_b')::uuid,'Audit B','audit-b-'||current_setting('qa.audit.store_b'),true);
insert into public.user_memberships(user_id,store_id,role,staff_profile) values
  (current_setting('qa.audit.owner')::uuid,current_setting('qa.audit.store_a')::uuid,'store_admin',null),
  (current_setting('qa.audit.staff')::uuid,current_setting('qa.audit.store_b')::uuid,'store_staff','vendedor'),
  (current_setting('qa.audit.other_staff')::uuid,current_setting('qa.audit.store_b')::uuid,'store_staff','vendedor'),
  (current_setting('qa.audit.no_vender')::uuid,current_setting('qa.audit.store_b')::uuid,'store_staff','caixa');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
  (current_setting('qa.audit.customer')::uuid,current_setting('qa.audit.store_b')::uuid,'Audit Customer','12345678901','11999999999','customer@example.invalid',current_setting('qa.audit.owner')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,status,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,submitted_at,consent_at)
values
  (current_setting('qa.audit.app_b')::uuid,gen_random_uuid(),current_setting('qa.audit.store_b')::uuid,current_setting('qa.audit.customer')::uuid,'submitted',10000,0,1,10000,current_date,current_setting('qa.audit.owner')::uuid,now(),now()),
  (current_setting('qa.audit.app_invisible')::uuid,gen_random_uuid(),current_setting('qa.audit.store_b')::uuid,current_setting('qa.audit.customer')::uuid,'needs_information',10000,0,1,10000,current_date,current_setting('qa.audit.other_staff')::uuid,now(),now()),
  (current_setting('qa.audit.app_no_vender')::uuid,gen_random_uuid(),current_setting('qa.audit.store_b')::uuid,current_setting('qa.audit.customer')::uuid,'needs_information',10000,0,1,10000,current_date,current_setting('qa.audit.no_vender')::uuid,now(),now()),
  (current_setting('qa.audit.app_submitted')::uuid,gen_random_uuid(),current_setting('qa.audit.store_b')::uuid,current_setting('qa.audit.customer')::uuid,'submitted',10000,0,1,10000,current_date,current_setting('qa.audit.other_staff')::uuid,now(),now());
insert into public.application_documents(store_id,application_id,document_type,file_name,mime_type,file_size_bytes,object_path,statement_month,uploaded_by)
values (current_setting('qa.audit.store_b')::uuid,current_setting('qa.audit.app_b')::uuid,'bank_statement','extrato.pdf','application/pdf',1000,
  current_setting('qa.audit.store_b')||'/'||current_setting('qa.audit.app_b')||'/extrato.pdf',date_trunc('month',current_date)::date,current_setting('qa.audit.owner')::uuid);
insert into public.application_documents(store_id,application_id,document_type,file_name,mime_type,file_size_bytes,object_path,statement_month,uploaded_by)
select current_setting('qa.audit.store_b')::uuid, target.application_id, documents.document_type,
  documents.document_type||'.pdf','application/pdf',1000,
  current_setting('qa.audit.store_b')||'/'||target.application_id||'/'||documents.file_name,
  documents.statement_month, target.created_by
from (values
  (current_setting('qa.audit.app_invisible')::uuid,current_setting('qa.audit.other_staff')::uuid),
  (current_setting('qa.audit.app_no_vender')::uuid,current_setting('qa.audit.no_vender')::uuid)
) as target(application_id,created_by)
cross join (values
  ('identity','identity.pdf',null::date),
  ('address','address.pdf',null::date),
  ('bank_statement','statement-1.pdf',date '2026-01-01'),
  ('bank_statement','statement-2.pdf',date '2026-02-01'),
  ('bank_statement','statement-3.pdf',date '2026-03-01'),
  ('payslip','payslip.pdf',null::date)
) as documents(document_type,file_name,statement_month);

-- A-01: the registered object remains denied through direct Storage policy.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.audit.owner'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
  if (select private.application_document_registered('not-a-real-path')) then raise exception 'unknown path reported as registered'; end if;
  if not (select private.application_document_registered(current_setting('qa.audit.store_b')||'/'||current_setting('qa.audit.app_b')||'/extrato.pdf')) then raise exception 'registered path not found through security definer helper'; end if;
end$$;
reset role;

-- A-02: direct customer writes require a matching capability, not only unit/autorship.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.audit.staff'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.audit.store_b'))::text,true);
set local role authenticated;
do $$begin
  if not (select private.store_can('vender')) then raise exception 'seller fixture lost vender capability'; end if;
  insert into public.customers(store_id,full_name,cpf,phone,email,created_by)
  values (current_setting('qa.audit.store_b')::uuid,'Staff Customer','10987654321','11988888888','staff-customer@example.invalid',current_setting('qa.audit.staff')::uuid);
end$$;
reset role;

-- A-03: reject cross-unit access, same-unit access to another seller's proposal, and a cashier without vender.
do $$begin
  if has_function_privilege('authenticated','private.submit_application_impl(uuid,jsonb)','execute') then
    raise exception 'authenticated role can bypass the guarded submission RPC';
  end if;
  if not has_function_privilege('authenticated','public.submit_application(uuid,jsonb)','execute') then
    raise exception 'authenticated role cannot execute the guarded submission RPC';
  end if;
end$$;
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.audit.store_a'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  begin perform public.submit_application(current_setting('qa.audit.app_b')::uuid,'[]'::jsonb); exception when insufficient_privilege or no_data_found then denied:=true; end;
  if not denied then raise exception 'cross-unit resubmission was accepted'; end if;
end$$;
reset role;

select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.audit.store_b'))::text,true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.audit.staff'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare v_state text; begin
  begin perform public.submit_application(current_setting('qa.audit.app_invisible')::uuid,'[]'::jsonb);
  exception when others then get stacked diagnostics v_state = returned_sqlstate; end;
  if v_state is distinct from '42501' then raise exception 'seller without own-only visibility was not denied first; SQLSTATE %',v_state; end if;
end$$;
reset role;
do $$begin
  if (select status from public.applications where id=current_setting('qa.audit.app_invisible')::uuid) <> 'needs_information' then
    raise exception 'invisible proposal changed despite denied resubmission';
  end if;
end$$;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.audit.no_vender'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare v_state text; begin
  begin perform public.submit_application(current_setting('qa.audit.app_no_vender')::uuid,'[]'::jsonb);
  exception when others then get stacked diagnostics v_state = returned_sqlstate; end;
  if v_state is distinct from '42501' then raise exception 'cashier without vender capability was not denied first; SQLSTATE %',v_state; end if;
end$$;
reset role;
do $$begin
  if (select status from public.applications where id=current_setting('qa.audit.app_no_vender')::uuid) <> 'needs_information' then
    raise exception 'cashier proposal changed despite denied resubmission';
  end if;
end$$;

-- A visible seller can retry an already submitted proposal without changing it.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.audit.other_staff'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
  perform public.submit_application(current_setting('qa.audit.app_submitted')::uuid,'[]'::jsonb);
end$$;
reset role;

-- A-08: same numeric values but changed result/surplus create a new snapshot version.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.audit.owner'),'role','service_role')::text,true);
set local role service_role;
do $$declare v1 integer; v2 integer; v3 integer; begin
  v1 := public.save_capacity_snapshot(current_setting('qa.audit.app_b')::uuid,'audit-v1','ready','{}'::uuid[],10000,4000,6000,1800,'{"decision":"ready"}'::jsonb);
  v2 := public.save_capacity_snapshot(current_setting('qa.audit.app_b')::uuid,'audit-v1','ready','{}'::uuid[],10000,4000,6000,1800,'{"decision":"ready"}'::jsonb);
  v3 := public.save_capacity_snapshot(current_setting('qa.audit.app_b')::uuid,'audit-v1','ready','{}'::uuid[],10000,4000,5000,1500,'{"decision":"recheck"}'::jsonb);
  if v1 <> 1 or v2 <> 1 or v3 <> 2 then raise exception 'capacity snapshot did not version surplus/result changes: %, %, %',v1,v2,v3; end if;
end$$;
do $$declare v_claim boolean; begin
  if not exists (select 1 from public.ai_review_queue(50) where id=current_setting('qa.audit.app_b')::uuid) then raise exception 'submitted application missing from AI queue'; end if;
  v_claim := public.claim_ai_review(current_setting('qa.audit.app_b')::uuid,'worker-a');
  if not v_claim or public.claim_ai_review(current_setting('qa.audit.app_b')::uuid,'worker-b') then raise exception 'AI claim is not exclusive'; end if;
  perform public.release_ai_review_claim(current_setting('qa.audit.app_b')::uuid,'worker-b');
  if not exists (select 1 from public.application_ai_review_claims where application_id=current_setting('qa.audit.app_b')::uuid and worker_id='worker-a') then raise exception 'wrong worker released AI claim'; end if;
  perform public.release_ai_review_claim(current_setting('qa.audit.app_b')::uuid,'worker-a');
  if exists (select 1 from public.application_ai_review_claims where application_id=current_setting('qa.audit.app_b')::uuid) then raise exception 'AI claim was not released by owner'; end if;
  if not exists (select 1 from public.statement_extraction_queue(40) where id=(select id from public.application_documents where application_id=current_setting('qa.audit.app_b')::uuid)) then raise exception 'bank statement missing from extraction queue'; end if;
end$$;
reset role;

-- A-04/A-05 remain covered by the JS webhook tests plus the provider-payment migration contract.
