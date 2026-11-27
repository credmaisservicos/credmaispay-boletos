-- Several units for one owner. Run after the migrations inside one transaction; always ROLLBACK (scripts/run-sql-tests.sh does it).
create function pg_temp.qa_fresh_mu_cpf() returns text language plpgsql volatile as $$
declare base text; digits text; total integer; check_digit integer;
begin
  loop
    base := lpad(floor(random() * 1000000000)::bigint::text, 9, '0');
    total := 0;
    for i in 1..9 loop total := total + substr(base, i, 1)::integer * (11 - i); end loop;
    check_digit := case when total % 11 < 2 then 0 else 11 - total % 11 end;
    digits := base || check_digit::text;
    total := 0;
    for i in 1..10 loop total := total + substr(digits, i, 1)::integer * (12 - i); end loop;
    check_digit := case when total % 11 < 2 then 0 else 11 - total % 11 end;
    digits := digits || check_digit::text;
    if digits !~ '^(.)\1{10}$' and not exists(select 1 from public.customers where cpf = digits) then return digits; end if;
  end loop;
end$$;

do $$declare k text; begin
  for k in select unnest(array['op','owner','staffa','mixed','other','nobody','sa','sb','sc','ca','cb','cc','newowner']) loop
    perform set_config('qa.mu.' || k, gen_random_uuid()::text, true);
  end loop;
end$$;
insert into auth.users(id,email) select current_setting('qa.mu.'||k)::uuid, current_setting('qa.mu.'||k)||'@example.invalid' from unnest(array['op','owner','staffa','mixed','other','nobody','newowner']) k;
-- A is inside the overdue grace (setup due 3 days ago), B is past it (due 40 days ago): billing already scheduled for
-- the two existing units, to prove approval and the generator never duplicate it. The foreign store starts later.
insert into public.stores(id,name,slug,billing_start_on) values
 (current_setting('qa.mu.sa')::uuid,'Unidade A QA','mu-a-'||current_setting('qa.mu.sa'),current_date-3),
 (current_setting('qa.mu.sb')::uuid,'Unidade B QA','mu-b-'||current_setting('qa.mu.sb'),current_date-40),
 (current_setting('qa.mu.sc')::uuid,'Loja de outro dono QA','mu-c-'||current_setting('qa.mu.sc'),current_date+30);
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.mu.op')::uuid,'operator','admin');
insert into public.user_memberships(user_id,store_id,role,staff_profile) values
 (current_setting('qa.mu.owner')::uuid,current_setting('qa.mu.sa')::uuid,'store_admin',null),
 (current_setting('qa.mu.staffa')::uuid,current_setting('qa.mu.sa')::uuid,'store_staff','vendedor'),
 (current_setting('qa.mu.mixed')::uuid,current_setting('qa.mu.sa')::uuid,'store_staff','vendedor'),
 (current_setting('qa.mu.other')::uuid,current_setting('qa.mu.sc')::uuid,'store_admin',null);
-- The owner's second unit and a staff member who is vendedor in A but administrator in B.
insert into public.store_branch_access(user_id,store_id,role) values
 (current_setting('qa.mu.owner')::uuid,current_setting('qa.mu.sb')::uuid,'store_admin'),
 (current_setting('qa.mu.mixed')::uuid,current_setting('qa.mu.sb')::uuid,'store_admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
 (current_setting('qa.mu.ca')::uuid,current_setting('qa.mu.sa')::uuid,'Cliente da Unidade A','19100000146','','',current_setting('qa.mu.owner')::uuid),
 (current_setting('qa.mu.cb')::uuid,current_setting('qa.mu.sb')::uuid,'Cliente da Unidade B','52998224725','','',current_setting('qa.mu.owner')::uuid),
 (current_setting('qa.mu.cc')::uuid,current_setting('qa.mu.sc')::uuid,'Cliente de Outro Dono',pg_temp.qa_fresh_mu_cpf(),'','',current_setting('qa.mu.other')::uuid);

-- 1. Owner, no header: first unit only (single-unit flow is preserved).
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.mu.owner'),'role','authenticated')::text,true);
select set_config('request.headers','{}',true);
set local role authenticated;
do $$begin
  if (select private.current_store_id()) is distinct from current_setting('qa.mu.sa')::uuid then raise exception 'default unit is not the first unit'; end if;
  if (select array_agg(id) from public.stores) is distinct from array[current_setting('qa.mu.sa')::uuid] then raise exception 'default unit saw other stores'; end if;
  if (select count(*) from public.customers)<>1 or not exists(select 1 from public.customers where id=current_setting('qa.mu.ca')::uuid) then raise exception 'no header: not only unit A customers (%)',(select count(*) from public.customers); end if;
end$$;
reset role;

-- 2. Header names unit B: B data only, admin there, nothing of A.
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.mu.sb'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  if (select private.current_store_id()) is distinct from current_setting('qa.mu.sb')::uuid then raise exception 'header B not honoured'; end if;
  if not (select private.is_store_admin()) then raise exception 'owner is not admin in B'; end if;
  if (select array_agg(id) from public.stores) is distinct from array[current_setting('qa.mu.sb')::uuid] then raise exception 'selected branch saw other stores'; end if;
  if (select count(*) from public.customers)<>1 or not exists(select 1 from public.customers where id=current_setting('qa.mu.cb')::uuid) then raise exception 'unit B sees other data'; end if;
  -- An operation aimed at A while the request is on B is refused (the wrong-tab case).
  begin
    insert into public.customers(store_id,full_name,cpf,phone,email,created_by) values(current_setting('qa.mu.sa')::uuid,'Cliente na unidade errada','45317828791','','',current_setting('qa.mu.owner')::uuid);
  exception when insufficient_privilege or check_violation then denied:=true; end;
  if not denied then raise exception 'inserted a customer in A on a request for B'; end if;
  insert into public.customers(store_id,full_name,cpf,phone,email,created_by) values(current_setting('qa.mu.sb')::uuid,'Cliente na unidade certa','45317828791','','',current_setting('qa.mu.owner')::uuid);
end$$;
reset role;

-- 3. Header names a unit of someone else, or an unknown one: no access at all, never a fallback to the first unit.
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.mu.sc'))::text,true);
set local role authenticated;
do $$begin
  if (select private.current_store_id()) is not null then raise exception 'foreign unit accepted by header'; end if;
  if (select private.is_store_admin()) or (select private.store_can('vender')) then raise exception 'rights granted on a foreign unit'; end if;
  if exists(select 1 from public.stores) then raise exception 'foreign unit header exposed the store directory'; end if;
  if (select count(*) from public.customers)<>0 then raise exception 'foreign unit customers leaked: %',(select count(*) from public.customers); end if;
end$$;
reset role;
select set_config('request.headers',jsonb_build_object('x-active-store',gen_random_uuid())::text,true);
set local role authenticated;
do $$begin
  if (select private.current_store_id()) is not null or exists(select 1 from public.stores) or (select count(*) from public.customers)<>0 then raise exception 'unknown unit accepted'; end if;
end$$;
reset role;
select set_config('request.headers','{"x-active-store":"not-a-uuid"}',true);
set local role authenticated;
do $$begin
  if (select private.current_store_id()) is not null then raise exception 'malformed header fell back to the first store'; end if;
end$$;
reset role;

-- 4. Staff of A cannot enter B by naming it (no autopromotion, no link by knowing the id).
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.mu.staffa'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.mu.sb'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  if (select private.current_store_id()) is not null or exists(select 1 from public.stores) or (select count(*) from public.customers)<>0 then raise exception 'staff of A entered B'; end if;
  begin insert into public.store_branch_access(user_id,store_id,role) values(current_setting('qa.mu.staffa')::uuid,current_setting('qa.mu.sb')::uuid,'store_admin');
  exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'authenticated user wrote a unit link'; end if;
end$$;
reset role;

-- 5. Role and profile are per unit: vendedor in A (no financeiro), administrator in B.
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.mu.mixed'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.mu.sa'))::text,true);
set local role authenticated;
do $$begin
  if (select private.store_can('financeiro')) or not (select private.store_can('vender')) or (select private.is_store_admin()) then raise exception 'wrong rights in A'; end if;
end$$;
reset role;
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.mu.sb'))::text,true);
set local role authenticated;
do $$begin
  if not (select private.store_can('financeiro')) or not (select private.is_store_admin()) then raise exception 'wrong rights in B'; end if;
end$$;
reset role;

-- 6. unit_role names the unit in the argument and ignores the header (storage paths).
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.mu.owner'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.mu.sb'))::text,true);
set local role authenticated;
do $$begin
  if (select private.unit_role(current_setting('qa.mu.sa'))) is distinct from 'store_admin' or (select private.unit_role(current_setting('qa.mu.sb'))) is distinct from 'store_admin' then raise exception 'owner role per unit'; end if;
  if (select private.unit_role(current_setting('qa.mu.sc'))) is not null or (select private.unit_role('x/y')) is not null then raise exception 'role in a foreign unit'; end if;
end$$;
reset role;

-- 7. Owner list: both units with billing state, the foreign unit never listed.
select set_config('request.headers','{}',true);
set local role authenticated;
do $$declare v record; n integer:=0; begin
  for v in select * from public.my_units() loop
    n:=n+1;
    if v.store_id=current_setting('qa.mu.sc')::uuid then raise exception 'foreign unit listed'; end if;
    if v.store_id=current_setting('qa.mu.sa')::uuid and not v.is_first then raise exception 'unit A is the first unit'; end if;
  end loop;
  if n<>2 then raise exception 'owner should list 2 units, got %',n; end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.mu.staffa'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare v record; begin
  select * into v from public.my_units();
  if v.billing is not null or v.open_fees is not null then raise exception 'staff sees billing detail'; end if;
end$$;
reset role;

-- 8. Adding a unit: only an administrator; e-mail forced to the owner's; documents of others refused; double send is a no-op.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.mu.staffa'),'role','authenticated')::text,true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  begin perform public.submit_unit_signup('{}'::jsonb); exception when insufficient_privilege then denied:=true; end;
  if not denied then raise exception 'staff requested a unit'; end if;
end$$;
reset role;
create function pg_temp.unit_data(p_cnpj text) returns jsonb language sql as $$
  select jsonb_build_object('name','Unidade Nova QA','person_type','pj','cnpj',p_cnpj,'legal_name','Empresa QA Ltda','segment','moveis',
    'responsible_name','Dono QA','responsible_cpf','52998224725','responsible_phone','11999990000','responsible_email','invasor@example.invalid',
    'phone','1133330000','email','nova@example.invalid','postal_code','01001000','address_line','Rua QA','address_number','10',
    'neighborhood','Centro','city','Sao Paulo','state','SP','cnpj_card_object_path','signup/forjado.pdf')
$$;
grant execute on function pg_temp.unit_data(text) to authenticated;
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.mu.owner'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.mu.sb'))::text,true);
set local role authenticated;
do $$declare v_id uuid; v_again boolean:=false; v_data jsonb; begin
  v_id:=public.submit_unit_signup(pg_temp.unit_data('11222333000181'));
  perform set_config('qa.mu.req',v_id::text,true);
  begin perform public.submit_unit_signup(pg_temp.unit_data('11222333000181')); exception when invalid_parameter_value then v_again:=true; end;
  if not v_again then raise exception 'same unit sent twice created two requests'; end if;
  if (select count(*) from public.my_unit_requests() where status='pending')<>1 then raise exception 'owner request not listed once'; end if;
end$$;
reset role;
do $$declare r public.store_signup_requests; begin
  select * into r from public.store_signup_requests where id=current_setting('qa.mu.req')::uuid;
  if r.origin<>'unit' or r.owner_user_id<>current_setting('qa.mu.owner')::uuid or r.status<>'pending' then raise exception 'request not stored as pending unit'; end if;
  if r.data->>'responsible_email'<>current_setting('qa.mu.owner')||'@example.invalid' then raise exception 'responsible e-mail not forced to the owner login'; end if;
  if r.data->>'cnpj_card_object_path'<>'' then raise exception 'forged document path kept'; end if;
  if r.data->>'unit_of'<>'Unidade B QA' then raise exception 'origin unit not recorded'; end if;
  if exists(select 1 from public.stores where name='Unidade Nova QA') then raise exception 'pending request already created a store'; end if;
  if exists(select 1 from public.store_fees f join public.stores s on s.id=f.store_id where s.name='Unidade Nova QA') then raise exception 'pending request billed'; end if;
end$$;

-- Another owner cannot request the same CNPJ while it is pending (no hijack by knowing a document).
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.mu.other'),'role','authenticated')::text,true);
select set_config('request.headers','{}',true);
set local role authenticated;
do $$declare blocked boolean:=false; begin
  begin perform public.submit_unit_signup(pg_temp.unit_data('11222333000181')); exception when invalid_parameter_value then blocked:=true; end;
  if not blocked then raise exception 'other owner requested a pending document'; end if;
end$$;
reset role;

-- 9. Approval by the operator: store created, owner linked as administrator, audited, no invite/login created.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.mu.op'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$declare v_store uuid; begin
  if (select count(*) from public.stores where id in (current_setting('qa.mu.sa')::uuid,current_setting('qa.mu.sb')::uuid,current_setting('qa.mu.sc')::uuid))<>3 then
    raise exception 'operator directory lost stores outside the active unit';
  end if;
  v_store:=public.approve_store_signup(current_setting('qa.mu.req')::uuid,'unidade-nova-qa-'||left(current_setting('qa.mu.req'),8));
  perform set_config('qa.mu.new',v_store::text,true);
end$$;
reset role;
do $$declare v_new uuid:=current_setting('qa.mu.new')::uuid; begin
  if not exists(select 1 from public.store_branch_access where user_id=current_setting('qa.mu.owner')::uuid and store_id=v_new and role='store_admin') then raise exception 'owner not linked to approved unit'; end if;
  if (select count(*) from public.user_memberships where store_id=v_new)<>0 then raise exception 'approval created a login for the unit'; end if;
  if (select count(*) from public.user_memberships where user_id=current_setting('qa.mu.owner')::uuid)<>1 or (select store_id from public.user_memberships where user_id=current_setting('qa.mu.owner')::uuid)<>current_setting('qa.mu.sa')::uuid then raise exception 'first unit of the owner changed'; end if;
  if not exists(select 1 from public.audit_events where store_id=v_new and event_type='store.unit_access_insert' and (details->>'target_user_id')=current_setting('qa.mu.owner')) then raise exception 'link not audited'; end if;
  if (select cnpj from public.stores where id=v_new)<>'11222333000181' then raise exception 'registration not applied'; end if;
  if (select billing_start_on from public.stores where id=v_new)<=current_date and (select trial_days from public.platform_settings where singleton)>0 then raise exception 'new unit billing starts before the trial ends'; end if;
end$$;
-- A second approval of the same request is refused.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.mu.op'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
do $$declare failed boolean:=false; begin
  begin perform public.approve_store_signup(current_setting('qa.mu.req')::uuid,'outro-slug-qa'); exception when invalid_parameter_value then failed:=true; end;
  if not failed then raise exception 'request approved twice'; end if;
end$$;
reset role;

-- 10. Billing: the daily generator creates fees per ACTIVE unit exactly once; the new unit has none yet; running it again adds nothing.
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$declare first_run integer; second_run integer; begin
  first_run:=public.generate_monthly_fees();
  second_run:=public.generate_monthly_fees();
  if second_run<>0 then raise exception 'generator not idempotent: % then %',first_run,second_run; end if;
  if exists(select 1 from public.store_fees where store_id=current_setting('qa.mu.new')::uuid) and (select trial_days from public.platform_settings where singleton)>0 then raise exception 'new unit billed during its trial'; end if;
  if (select count(*) from public.store_fees where store_id=current_setting('qa.mu.sa')::uuid and kind='setup')>1 or (select count(*) from public.store_fees where store_id=current_setting('qa.mu.sb')::uuid and kind='setup')>1 then raise exception 'duplicate setup fee'; end if;
  if (select count(*) from public.store_fees where store_id in (current_setting('qa.mu.sa')::uuid,current_setting('qa.mu.sb')::uuid))
     <> (select count(*) from (select distinct store_id,kind,reference_month from public.store_fees where store_id in (current_setting('qa.mu.sa')::uuid,current_setting('qa.mu.sb')::uuid)) d) then raise exception 'duplicated fee rows'; end if;
end$$;
reset role;

-- 11. The new unit is usable by the owner with the header, and blocking one unit does not block the other.
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.mu.owner'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.mu.new'))::text,true);
set local role authenticated;
do $$begin
  if (select private.current_store_id()) is distinct from current_setting('qa.mu.new')::uuid or not (select private.is_store_admin()) then raise exception 'owner cannot use the approved unit'; end if;
end$$;
reset role;
-- 12. Notifications of a unit also reach the linked owner, once.
do $$declare v_app uuid:=gen_random_uuid(); begin
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_app,gen_random_uuid(),current_setting('qa.mu.sb')::uuid,current_setting('qa.mu.cb')::uuid,1000,0,1,1000,current_date+30,current_setting('qa.mu.owner')::uuid,now());
  -- The owner is not a membership of B, so only a link copy can reach them; the B member gets the native one.
  insert into public.user_memberships(user_id,store_id,role) values(current_setting('qa.mu.nobody')::uuid,current_setting('qa.mu.sb')::uuid,'store_staff');
  insert into public.user_notifications(user_id,store_id,application_id,event_type)
  select m.user_id, m.store_id, v_app, 'application.approved' from public.user_memberships m where m.store_id=current_setting('qa.mu.sb')::uuid;
  if (select count(*) from public.user_notifications where application_id=v_app and user_id=current_setting('qa.mu.owner')::uuid)<>1 then raise exception 'linked owner did not get exactly one copy'; end if;
  if (select count(*) from public.user_notifications where application_id=v_app and user_id=current_setting('qa.mu.nobody')::uuid)<>1 then raise exception 'native recipient duplicated'; end if;
  perform set_config('qa.mu.app',v_app::text,true);
end$$;

-- 12b. notify_store reaches a unit whose only member is the linked owner (a freshly approved unit), once.
do $$declare v_d uuid:=gen_random_uuid(); v_cust uuid:=gen_random_uuid(); v_app uuid:=gen_random_uuid(); begin
  insert into public.stores(id,name,slug,billing_start_on) values(v_d,'Unidade D QA','mu-d-'||v_d,current_date+30);
  insert into public.store_branch_access(user_id,store_id,role) values(current_setting('qa.mu.owner')::uuid,v_d,'store_admin');
  insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values(v_cust,v_d,'Cliente D','45317828791','','',current_setting('qa.mu.owner')::uuid);
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_app,gen_random_uuid(),v_d,v_cust,1000,0,1,1000,current_date+30,current_setting('qa.mu.owner')::uuid,now());
  perform private.notify_store(v_d,'application.approved','/loja',v_app,'{}'::jsonb);
  if (select count(*) from public.user_notifications where application_id=v_app and user_id=current_setting('qa.mu.owner')::uuid)<>1 then raise exception 'link-only owner did not get exactly one notification'; end if;
end$$;

-- 12c. Documents of an application of unit B can be attached while the request carries no header (storage requests).
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.mu.owner'),'role','authenticated')::text,true);
select set_config('request.headers','{}',true);
set local role authenticated;
do $$begin
  if not (select private.unit_application_open(current_setting('qa.mu.sb'),current_setting('qa.mu.app'))) then raise exception 'owner cannot attach documents in unit B'; end if;
  if (select private.unit_application_open(current_setting('qa.mu.sa'),current_setting('qa.mu.app'))) then raise exception 'application accepted under the wrong unit folder'; end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.mu.staffa'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
  if (select private.unit_application_open(current_setting('qa.mu.sb'),current_setting('qa.mu.app'))) then raise exception 'staff of A attached documents in B'; end if;
end$$;
reset role;

-- The setup of B (generated above) was created 40 days ago and is past the grace period: B is blocked, A is not.
update public.store_fees set created_at = now() - interval '40 days' where store_id = current_setting('qa.mu.sb')::uuid and kind = 'setup';
select set_config('request.headers','{}',true);
set local role authenticated;
do $$declare a record; b record; begin
  select * into a from public.my_units() where store_id=current_setting('qa.mu.sa')::uuid;
  select * into b from public.my_units() where store_id=current_setting('qa.mu.sb')::uuid;
  if b.billing<>'blocked' or a.billing='blocked' then raise exception 'block must stay in unit B (a=%, b=%)',a.billing,b.billing; end if;
end$$;
reset role;

-- 12d. Same company, second address: allowed after the first unit was approved by the queue; a formatted document of
-- another owner stays refused; a unit request keeps its origin when reanalysed.
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.mu.owner'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.mu.new'))::text,true);
set local role authenticated;
do $$declare v_id uuid; begin
  v_id:=public.submit_unit_signup(pg_temp.unit_data('11222333000181')||'{"address_number":"99","name":"Unidade Mesmo CNPJ QA"}'::jsonb);
  perform set_config('qa.mu.req2',v_id::text,true);
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.mu.other'),'role','authenticated')::text,true);
select set_config('request.headers','{}',true);
set local role authenticated;
do $$declare blocked boolean:=false; begin
  begin perform public.submit_unit_signup(pg_temp.unit_data('11.222.333/0001-81')); exception when invalid_parameter_value then blocked:=true; end;
  if not blocked then raise exception 'formatted document of another owner accepted'; end if;
end$$;
reset role;
do $$declare v_rev uuid; begin
  insert into public.store_signup_requests(data,origin,parent_request_id) select data,'revision',id from public.store_signup_requests where id=current_setting('qa.mu.req2')::uuid returning id into v_rev;
  if (select origin||':'||owner_user_id::text from public.store_signup_requests where id=v_rev)<>'unit:'||current_setting('qa.mu.owner') then raise exception 'revision lost the unit origin'; end if;
end$$;

-- 13. The persistent switch is gone and storage follows the unit in the path, not the header.
do $$begin
  if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('switch_store','my_branches')) then raise exception 'persistent switch still exists'; end if;
end$$;
do $$begin
  if has_column_privilege('anon','public.stores','id','select') then raise exception 'anonymous access to the store directory'; end if;
end$$;
