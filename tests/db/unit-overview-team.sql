-- Consolidated units summary and team access per unit (migration 189). Standalone fixtures; the runner rolls back.
-- Units: A (first unit of the owner), B (extra unit of the owner), C (someone else's). 1206 sales in A feed the aggregates.
create function pg_temp.qa_fresh_uo_cpf() returns text language plpgsql volatile as $$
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
  for k in select unnest(array['owner','ownerb','mixed','staffa','staffb','onlyb','other','sa','sb','sc','ca','cb','cc']) loop
    perform set_config('qa.uo.' || k, gen_random_uuid()::text, true);
  end loop;
end$$;
insert into auth.users(id,email) select current_setting('qa.uo.'||k)::uuid, current_setting('qa.uo.'||k)||'@example.invalid' from unnest(array['owner','ownerb','mixed','staffa','staffb','onlyb','other']) k;
insert into public.stores(id,name,slug,billing_start_on) values
 (current_setting('qa.uo.sa')::uuid,'Unidade A UO','uo-a-'||current_setting('qa.uo.sa'),current_date+30),
 (current_setting('qa.uo.sb')::uuid,'Unidade B UO','uo-b-'||current_setting('qa.uo.sb'),current_date+30),
 (current_setting('qa.uo.sc')::uuid,'Unidade C UO','uo-c-'||current_setting('qa.uo.sc'),current_date+30);
insert into public.user_memberships(user_id,store_id,role,staff_profile) values
 (current_setting('qa.uo.owner')::uuid,current_setting('qa.uo.sa')::uuid,'store_admin',null),
 (current_setting('qa.uo.ownerb')::uuid,current_setting('qa.uo.sb')::uuid,'store_admin',null),
 (current_setting('qa.uo.mixed')::uuid,current_setting('qa.uo.sa')::uuid,'store_staff','vendedor'),
 (current_setting('qa.uo.staffa')::uuid,current_setting('qa.uo.sa')::uuid,'store_staff','vendedor'),
 (current_setting('qa.uo.staffb')::uuid,current_setting('qa.uo.sb')::uuid,'store_staff','gerente'),
 (current_setting('qa.uo.onlyb')::uuid,current_setting('qa.uo.sb')::uuid,'store_staff','vendedor'),
 (current_setting('qa.uo.other')::uuid,current_setting('qa.uo.sc')::uuid,'store_admin',null);
-- Owner: admin of A (first) and B (link). Mixed: staff in A, administrator in B. Staffb: first unit B (gerente) plus a link to A as caixa.
insert into public.store_branch_access(user_id,store_id,role,staff_profile) values
 (current_setting('qa.uo.owner')::uuid,current_setting('qa.uo.sb')::uuid,'store_admin',null),
 (current_setting('qa.uo.ownerb')::uuid,current_setting('qa.uo.sa')::uuid,'store_admin',null),
 (current_setting('qa.uo.mixed')::uuid,current_setting('qa.uo.sb')::uuid,'store_admin',null),
 (current_setting('qa.uo.staffb')::uuid,current_setting('qa.uo.sa')::uuid,'store_staff','caixa');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
 (current_setting('qa.uo.ca')::uuid,current_setting('qa.uo.sa')::uuid,'Cliente A UO','19100000146','','',current_setting('qa.uo.owner')::uuid),
 (current_setting('qa.uo.cb')::uuid,current_setting('qa.uo.sb')::uuid,'Cliente B UO','52998224725','','',current_setting('qa.uo.owner')::uuid),
 (current_setting('qa.uo.cc')::uuid,current_setting('qa.uo.sc')::uuid,'Cliente C UO',pg_temp.qa_fresh_uo_cpf(),'','',current_setting('qa.uo.other')::uuid);

-- 1206 sales in A (R$ 100,00 each; 6 cancelled; 4 outside the period); 2 in B; 1 in C. Several payouts in each state.
create temp table qa_uo_keys(n integer primary key, app_id uuid default gen_random_uuid(), sale_id uuid default gen_random_uuid());
insert into qa_uo_keys(n) select n from generate_series(1,1209) n;
insert into public.applications(id,store_id,customer_id,request_key,protocol,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,sale_description,created_by)
select k.app_id,
  current_setting(case when n<=1206 then 'qa.uo.sa' when n<=1208 then 'qa.uo.sb' else 'qa.uo.sc' end)::uuid,
  current_setting(case when n<=1206 then 'qa.uo.ca' when n<=1208 then 'qa.uo.cb' else 'qa.uo.cc' end)::uuid,
  gen_random_uuid(),'UOQA-'||k.app_id,10000,0,1,10000,current_date+30,'UO QA',
  current_setting(case when n<=1206 then 'qa.uo.owner' when n<=1208 then 'qa.uo.owner' else 'qa.uo.other' end)::uuid
from qa_uo_keys k;
-- Period under test: 2026-11-01 .. 2026-11-30 (Sao Paulo). Day 1 03:00Z is the first instant; Dec 1 03:00Z is outside.
insert into public.sales(id,store_id,application_id,status,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by,created_at)
select k.sale_id,a.store_id,k.app_id,
  case when k.n between 1 and 6 then 'cancelled' else 'active' end,
  10000,0,1,10000,10000,a.created_by,
  case when k.n = 7 then '2026-11-01T02:59:59Z'::timestamptz      -- 31/10 23:59:59 Sao Paulo: outside
       when k.n = 8 then '2026-12-01T03:00:00Z'::timestamptz      -- 01/12 00:00 Sao Paulo: outside
       when k.n = 9 then '2026-11-01T03:00:00Z'::timestamptz      -- 01/11 00:00 Sao Paulo: inside
       when k.n = 10 then '2026-12-01T02:59:59Z'::timestamptz     -- 30/11 23:59:59 Sao Paulo: inside
       when k.n = 11 then '2026-09-15T12:00:00Z'::timestamptz     -- outside
       else '2026-11-15T12:00:00Z'::timestamptz end
from qa_uo_keys k join public.applications a on a.id = k.app_id;
-- Waiting proposals (current state): 3 in A, 1 in B, 1 in C; their status does not touch the sales above.
insert into public.applications(store_id,customer_id,request_key,protocol,status,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,sale_description,created_by,submitted_at,consent_at)
select s.store, s.cust, gen_random_uuid(), 'UOW-'||gen_random_uuid(), s.st, 5000,0,1,5000,current_date+30,'UO waiting',s.usr, now(), now()
from (values
  (current_setting('qa.uo.sa')::uuid,current_setting('qa.uo.ca')::uuid,'submitted',current_setting('qa.uo.owner')::uuid),
  (current_setting('qa.uo.sa')::uuid,current_setting('qa.uo.ca')::uuid,'in_review',current_setting('qa.uo.owner')::uuid),
  (current_setting('qa.uo.sa')::uuid,current_setting('qa.uo.ca')::uuid,'in_review',current_setting('qa.uo.owner')::uuid),
  (current_setting('qa.uo.sa')::uuid,current_setting('qa.uo.ca')::uuid,'needs_information',current_setting('qa.uo.owner')::uuid),
  (current_setting('qa.uo.sb')::uuid,current_setting('qa.uo.cb')::uuid,'submitted',current_setting('qa.uo.owner')::uuid),
  (current_setting('qa.uo.sc')::uuid,current_setting('qa.uo.cc')::uuid,'submitted',current_setting('qa.uo.other')::uuid)) s(store,cust,st,usr);
-- Advances in A on distinct sales: awaiting 950, pending 950, processing 950, failed 950, completed in period 950 x2, completed outside 950, cancelled 950.
insert into public.store_payouts(store_id,sale_id,source,amount_cents,gross_cents,commission_cents,status,created_at,completed_at,cancelled_at)
select a.store_id, k.sale_id, 'advance', 950, 1000, 50, p.st, '2026-11-02T12:00:00Z', p.done, case when p.st = 'cancelled' then now() end
from (values (20,'awaiting_approval',null::timestamptz),(21,'pending',null),(22,'processing',null),(23,'failed',null),
  (24,'completed','2026-11-10T12:00:00Z'::timestamptz),(25,'completed','2026-11-12T12:00:00Z'::timestamptz),
  (26,'completed','2026-12-01T15:00:00Z'::timestamptz),(27,'cancelled',null)) p(n,st,done)
join qa_uo_keys k on k.n = p.n join public.applications a on a.id = k.app_id;
-- One awaiting advance in B and one in C (never visible to the owner's A summary).
insert into public.store_payouts(store_id,sale_id,source,amount_cents,gross_cents,commission_cents,status,created_at)
select a.store_id, k.sale_id, 'advance', 1900, 2000, 100, 'awaiting_approval', '2026-11-02T12:00:00Z'
from qa_uo_keys k join public.applications a on a.id = k.app_id where k.n in (1207, 1209);
grant select on qa_uo_keys to authenticated;

-- 1. Owner (admin of A and B): both units, exact numbers, nothing of C.
insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
select gen_random_uuid(),user_id,'verified','totp',now(),now() from unnest(array[current_setting('qa.uo.owner')::uuid,current_setting('qa.uo.ownerb')::uuid,current_setting('qa.uo.mixed')::uuid,current_setting('qa.uo.other')::uuid,current_setting('qa.uo.staffa')::uuid]) fixture(user_id);

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.uo.owner'),'role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
select set_config('request.headers','{}',true);
set local role authenticated;
do $$declare a record; b record; n integer; begin
  select count(*) into n from public.owner_units_summary('2026-11-01','2026-11-30');
  if n <> 2 then raise exception 'owner should see exactly units A and B, saw %', n; end if;
  select * into a from public.owner_units_summary('2026-11-01','2026-11-30') where store_id = current_setting('qa.uo.sa')::uuid;
  select * into b from public.owner_units_summary('2026-11-01','2026-11-30') where store_id = current_setting('qa.uo.sb')::uuid;
  -- A: 1206 sales; 6 cancelled; 4 outside by date (n=7,8,11 are not cancelled; n=1..6 cancelled) => counted: 1206-6-3 = 1197.
  if a.sales_count <> 1197 or a.sales_cents <> 1197 * 10000 then raise exception 'A sales wrong: % / %', a.sales_count, a.sales_cents; end if;
  if a.sales_cancelled_count <> 6 then raise exception 'A cancelled wrong: %', a.sales_cancelled_count; end if;
  if a.applications_waiting <> 3 then raise exception 'A waiting proposals wrong: %', a.applications_waiting; end if;
  if a.advances_open_count <> 3 or a.advances_open_cents <> 2850 then raise exception 'A open advances wrong: % / %', a.advances_open_count, a.advances_open_cents; end if;
  if a.advances_completed_count <> 2 or a.advances_completed_cents <> 1900 then raise exception 'A completed advances wrong: % / %', a.advances_completed_count, a.advances_completed_cents; end if;
  if a.advances_review_count <> 1 then raise exception 'A review advances wrong'; end if;
  if not a.is_first or b.is_first then raise exception 'first unit flag wrong'; end if;
  if b.sales_count <> 2 or b.applications_waiting <> 1 or b.advances_open_count <> 1 or b.advances_open_cents <> 1900 then raise exception 'B figures wrong'; end if;
  -- Filter by unit.
  select count(*) into n from public.owner_units_summary('2026-11-01','2026-11-30', current_setting('qa.uo.sb')::uuid);
  if n <> 1 then raise exception 'unit filter returned % rows', n; end if;
  -- Period end exclusive of the next day: Dec 1 03:00Z sale is not in November, but is in a Dec-1 period.
  select * into a from public.owner_units_summary('2026-12-01','2026-12-01', current_setting('qa.uo.sa')::uuid);
  if a.sales_count <> 1 or a.advances_completed_count <> 1 then raise exception 'December 1st boundary wrong: % / %', a.sales_count, a.advances_completed_count; end if;
end$$;
-- A foreign unit, a bad period, an absurd period: refused, never an empty result.
do $$declare blocked int := 0; begin
  begin perform * from public.owner_units_summary('2026-11-01','2026-11-30', current_setting('qa.uo.sc')::uuid); exception when insufficient_privilege then blocked := blocked + 1; end;
  begin perform * from public.owner_units_summary('2026-11-30','2026-11-01'); exception when invalid_parameter_value then blocked := blocked + 1; end;
  begin perform * from public.owner_units_summary('2010-01-01','2026-11-01'); exception when invalid_parameter_value then blocked := blocked + 1; end;
  begin perform * from public.owner_units_summary(null,'2026-11-01'); exception when invalid_parameter_value then blocked := blocked + 1; end;
  if blocked <> 4 then raise exception 'summary accepted a bad argument (% of 4 refused)', blocked; end if;
end$$;
reset role;

-- 2. Staff in A who administers B (mixed): only B in the consolidated view.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.uo.mixed'),'role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
set local role authenticated;
do $$declare ids uuid[]; begin
  select array_agg(store_id) into ids from public.owner_units_summary('2026-11-01','2026-11-30');
  if ids is null or array_length(ids,1) <> 1 or ids[1] <> current_setting('qa.uo.sb')::uuid then raise exception 'mixed account must see only B, saw %', ids; end if;
end$$;
reset role;
-- Plain staff, an administrator of another owner, and anonymous: no access to this owner's units.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.uo.staffa'),'role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
set local role authenticated;
do $$declare blocked boolean := false; begin
  begin perform * from public.owner_units_summary('2026-11-01','2026-11-30'); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'staff read the consolidated summary'; end if;
end$$;
reset role;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.uo.other'),'role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
set local role authenticated;
do $$declare ids uuid[]; begin
  select array_agg(store_id) into ids from public.owner_units_summary('2026-11-01','2026-11-30');
  if ids <> array[current_setting('qa.uo.sc')::uuid] then raise exception 'another owner saw other units: %', ids; end if;
end$$;
reset role;
set local role anon;
do $$declare blocked boolean := false; begin
  begin perform * from public.owner_units_summary('2026-11-01','2026-11-30'); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'anonymous executed the summary'; end if;
  blocked := false;
  begin perform * from public.grant_unit_staff_access(gen_random_uuid(), gen_random_uuid(), 'vendedor'); exception when insufficient_privilege then blocked := true; end;
  if not blocked then raise exception 'anonymous executed grant'; end if;
end$$;
reset role;

-- 3. Team: the owner works on B (header). Candidates are only staff of units the owner administers.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.uo.owner'),'role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.uo.sb'))::text,true);
set local role authenticated;
do $$begin
  begin perform public.set_store_staff_active(current_setting('qa.uo.onlyb')::uuid,false); raise exception 'linked administrator deactivated a unit member'; exception when insufficient_privilege then null; end;
  begin perform public.set_store_staff_profile(current_setting('qa.uo.onlyb')::uuid,'caixa'); raise exception 'linked administrator changed a unit profile'; exception when insufficient_privilege then null; end;
  begin perform public.set_store_staff_permissions(current_setting('qa.uo.onlyb')::uuid,'{}'::jsonb); raise exception 'linked administrator changed unit permissions'; exception when insufficient_privilege then null; end;
  begin perform public.set_staff_visibility(true); raise exception 'linked administrator changed team visibility'; exception when insufficient_privilege then null; end;
  begin perform public.end_user_sessions(current_setting('qa.uo.onlyb')::uuid); raise exception 'linked administrator ended unit sessions'; exception when insufficient_privilege then null; end;
  begin perform public.grant_unit_staff_access(current_setting('qa.uo.staffa')::uuid,current_setting('qa.uo.sb')::uuid,'caixa'); raise exception 'linked administrator granted unit access'; exception when insufficient_privilege then null; end;
end$$;
reset role;
do $$begin
  if not (select active from public.user_memberships where user_id=current_setting('qa.uo.onlyb')::uuid) then raise exception 'linked admin changed the account-wide active state'; end if;
  if (select staff_profile from public.user_memberships where user_id=current_setting('qa.uo.onlyb')::uuid) <> 'vendedor' then raise exception 'linked admin changed the direct unit profile'; end if;
end$$;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.uo.ownerb'),'role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.uo.sb'))::text,true);
set local role authenticated;
do $$declare ids uuid[]; r text; begin
  select array_agg(user_id) into ids from public.unit_team_candidates(current_setting('qa.uo.sb')::uuid);
  if not (current_setting('qa.uo.staffa')::uuid = any(ids)) then raise exception 'staff of A not offered for B: %', ids; end if;
  if current_setting('qa.uo.other')::uuid = any(ids) or current_setting('qa.uo.mixed')::uuid = any(ids) or current_setting('qa.uo.owner')::uuid = any(ids) or current_setting('qa.uo.ownerb')::uuid = any(ids) then raise exception 'candidates include a stranger, an administrator or oneself: %', ids; end if;
  if current_setting('qa.uo.staffb')::uuid = any(ids) then raise exception 'person who already has B listed as candidate'; end if;
  r := public.grant_unit_staff_access(current_setting('qa.uo.staffa')::uuid, current_setting('qa.uo.sb')::uuid, 'vendedor');
  if r <> 'ok' then raise exception 'grant returned %', r; end if;
  r := public.grant_unit_staff_access(current_setting('qa.uo.staffa')::uuid, current_setting('qa.uo.sb')::uuid, 'caixa');
  if r <> 'already' then raise exception 'repeated grant returned %', r; end if;
  -- Never: administrator of B (mixed), a stranger's administrator (other), oneself, an unknown id, a bad profile.
  if public.grant_unit_staff_access(current_setting('qa.uo.mixed')::uuid, current_setting('qa.uo.sb')::uuid, 'vendedor') <> 'not_eligible' then raise exception 'granted over an administrator'; end if;
  if public.grant_unit_staff_access(current_setting('qa.uo.other')::uuid, current_setting('qa.uo.sb')::uuid, 'vendedor') <> 'not_eligible' then raise exception 'granted to a stranger'; end if;
  if public.grant_unit_staff_access(gen_random_uuid(), current_setting('qa.uo.sb')::uuid, 'vendedor') <> 'not_eligible' then raise exception 'granted to an unknown id'; end if;
  begin perform public.grant_unit_staff_access(current_setting('qa.uo.ownerb')::uuid, current_setting('qa.uo.sb')::uuid, 'vendedor'); raise exception 'self grant accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.grant_unit_staff_access(current_setting('qa.uo.staffa')::uuid, current_setting('qa.uo.sb')::uuid, 'admin'); raise exception 'bad profile accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.grant_unit_staff_access(current_setting('qa.uo.staffa')::uuid, current_setting('qa.uo.sb')::uuid, 'store_admin'); raise exception 'admin profile accepted'; exception when invalid_parameter_value then null; end;
  -- The request is on B: A and C cannot be managed from it.
  begin perform public.grant_unit_staff_access(current_setting('qa.uo.staffb')::uuid, current_setting('qa.uo.sa')::uuid, 'vendedor'); raise exception 'granted into A on a request for B'; exception when insufficient_privilege then null; end;
  begin perform * from public.unit_team_candidates(current_setting('qa.uo.sc')::uuid); raise exception 'candidates of a foreign unit'; exception when insufficient_privilege then null; end;
  begin perform public.revoke_unit_staff_access(current_setting('qa.uo.staffb')::uuid, current_setting('qa.uo.sc')::uuid); raise exception 'revoked on a foreign unit'; exception when insufficient_privilege then null; end;
end$$;
reset role;
do $$begin
  if (select count(*) from public.store_branch_access where user_id = current_setting('qa.uo.staffa')::uuid and store_id = current_setting('qa.uo.sb')::uuid) <> 1 then raise exception 'grant duplicated the link'; end if;
  if (select staff_profile from public.store_branch_access where user_id = current_setting('qa.uo.staffa')::uuid and store_id = current_setting('qa.uo.sb')::uuid) <> 'vendedor' then raise exception 'repeated grant changed the profile'; end if;
  if (select role from public.store_branch_access where user_id = current_setting('qa.uo.staffa')::uuid and store_id = current_setting('qa.uo.sb')::uuid) <> 'store_staff' then raise exception 'granted role is not staff'; end if;
end$$;
-- The staff member now works in B with the profile granted, and still works in A.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.uo.staffa'),'role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.uo.sb'))::text,true);
set local role authenticated;
do $$begin
  if (select private.current_store_id()) is distinct from current_setting('qa.uo.sb')::uuid then raise exception 'granted staff cannot work in B'; end if;
  if (select private.is_store_admin()) then raise exception 'granted staff became administrator'; end if;
  if not (select private.store_can('vender')) or (select private.store_can('financeiro')) then raise exception 'profile vendedor not applied in B'; end if;
  begin perform * from public.unit_team_candidates(current_setting('qa.uo.sb')::uuid); raise exception 'granted staff listed candidates'; exception when insufficient_privilege then null; end;
  begin perform public.grant_unit_staff_access(current_setting('qa.uo.staffb')::uuid, current_setting('qa.uo.sb')::uuid, 'vendedor'); raise exception 'staff granted access'; exception when insufficient_privilege then null; end;
  begin perform public.revoke_unit_staff_access(current_setting('qa.uo.onlyb')::uuid, current_setting('qa.uo.sb')::uuid); raise exception 'staff revoked access'; exception when insufficient_privilege then null; end;
end$$;
reset role;
select set_config('request.headers','{}',true);
set local role authenticated;
do $$begin
  if (select private.current_store_id()) is distinct from current_setting('qa.uo.sa')::uuid then raise exception 'first unit of the granted staff changed'; end if;
end$$;
reset role;
-- Administrator of another owner cannot touch these teams; mixed (administrator of B, staff of A) can manage B only.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.uo.other'),'role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.uo.sc'))::text,true);
set local role authenticated;
do $$begin
  if public.grant_unit_staff_access(current_setting('qa.uo.staffa')::uuid, current_setting('qa.uo.sc')::uuid, 'vendedor') <> 'not_eligible' then raise exception 'stranger eligible'; end if;
  begin perform public.revoke_unit_staff_access(current_setting('qa.uo.staffa')::uuid, current_setting('qa.uo.sb')::uuid); raise exception 'revoked in a unit the actor does not administer'; exception when insufficient_privilege then null; end;
end$$;
reset role;

-- 4. Profile per unit, then revoke B: A stays, the account stays active.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.uo.ownerb'),'role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.uo.sb'))::text,true);
set local role authenticated;
do $$declare r text; begin
  if public.set_unit_staff_profile(current_setting('qa.uo.staffa')::uuid, current_setting('qa.uo.sb')::uuid, 'caixa') <> 'ok' then raise exception 'profile change failed'; end if;
  if public.set_unit_staff_profile(current_setting('qa.uo.mixed')::uuid, current_setting('qa.uo.sb')::uuid, 'caixa') <> 'not_found' then raise exception 'edited an administrator'; end if;
end$$;
reset role;
do $$begin
  if (select staff_profile from public.user_memberships where user_id = current_setting('qa.uo.staffa')::uuid) <> 'vendedor' then raise exception 'B profile change leaked into the first unit'; end if;
  if (select staff_profile from public.store_branch_access where user_id = current_setting('qa.uo.staffa')::uuid and store_id = current_setting('qa.uo.sb')::uuid) <> 'caixa' then raise exception 'B profile not saved'; end if;
end$$;
set local role authenticated;
do $$declare r text; begin
  r := public.revoke_unit_staff_access(current_setting('qa.uo.staffa')::uuid, current_setting('qa.uo.sb')::uuid);
  if r <> 'ok' then raise exception 'revoke returned %', r; end if;
  if public.revoke_unit_staff_access(current_setting('qa.uo.staffa')::uuid, current_setting('qa.uo.sb')::uuid) <> 'already' then raise exception 'repeated revoke not idempotent'; end if;
  if public.revoke_unit_staff_access(current_setting('qa.uo.mixed')::uuid, current_setting('qa.uo.sb')::uuid) <> 'not_staff' then raise exception 'revoked an administrator'; end if;
  begin perform public.revoke_unit_staff_access(current_setting('qa.uo.ownerb')::uuid, current_setting('qa.uo.sb')::uuid); raise exception 'revoked own access'; exception when invalid_parameter_value then null; end;
  if public.revoke_unit_staff_access(current_setting('qa.uo.onlyb')::uuid, current_setting('qa.uo.sb')::uuid) <> 'only_unit' then raise exception 'removed the only unit of a person'; end if;
end$$;
reset role;
do $$begin
  if not exists (select 1 from public.user_memberships where user_id = current_setting('qa.uo.onlyb')::uuid and store_id = current_setting('qa.uo.sb')::uuid and active) then raise exception 'only-unit person changed'; end if;
  if not (select active from public.user_memberships where user_id = current_setting('qa.uo.staffa')::uuid) then raise exception 'revoking B deactivated the account'; end if;
  if exists (select 1 from public.store_branch_access where user_id = current_setting('qa.uo.staffa')::uuid and store_id = current_setting('qa.uo.sb')::uuid) then raise exception 'link to B still exists'; end if;
  if (select store_id from public.user_memberships where user_id = current_setting('qa.uo.staffa')::uuid) <> current_setting('qa.uo.sa')::uuid then raise exception 'A lost'; end if;
end$$;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.uo.staffa'),'role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.uo.sb'))::text,true);
set local role authenticated;
do $$begin
  if (select private.current_store_id()) is not null then raise exception 'revoked staff still reaches B'; end if;
end$$;
reset role;
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.uo.sa'))::text,true);
set local role authenticated;
do $$begin
  if (select private.current_store_id()) is distinct from current_setting('qa.uo.sa')::uuid or not (select private.store_can('vender')) then raise exception 'revoking B broke access to A'; end if;
end$$;
reset role;

-- 5. First unit of the person is B (staffb: B gerente + link to A as caixa): revoking B moves the account to A atomically.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.uo.ownerb'),'role','authenticated','aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.uo.sb'))::text,true);
set local role authenticated;
do $$begin
  if (select other_units from public.unit_staff_scope(current_setting('qa.uo.sb')::uuid) where user_id = current_setting('qa.uo.staffb')::uuid) <> 1 then raise exception 'scope of the two-unit person wrong'; end if;
  if (select other_units from public.unit_staff_scope(current_setting('qa.uo.sb')::uuid) where user_id = current_setting('qa.uo.onlyb')::uuid) <> 0 then raise exception 'scope of the one-unit person wrong'; end if;
  if public.revoke_unit_staff_access(current_setting('qa.uo.staffb')::uuid, current_setting('qa.uo.sb')::uuid) <> 'ok' then raise exception 'first-unit revoke failed'; end if;
end$$;
reset role;
do $$declare m public.user_memberships; begin
  select * into m from public.user_memberships where user_id = current_setting('qa.uo.staffb')::uuid;
  if m.store_id <> current_setting('qa.uo.sa')::uuid or m.role <> 'store_staff' or m.staff_profile <> 'caixa' or not m.active then raise exception 'first unit not moved to A with its own profile: %', m; end if;
  if exists (select 1 from public.store_branch_access where user_id = current_setting('qa.uo.staffb')::uuid and store_id = current_setting('qa.uo.sb')::uuid) then raise exception 'B link kept'; end if;
end$$;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.uo.staffb'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers','{}',true);
set local role authenticated;
do $$begin
  if (select private.current_store_id()) is distinct from current_setting('qa.uo.sa')::uuid or (select private.store_can('vender')) or not (select private.store_can('financeiro')) then raise exception 'moved person does not work in A as caixa'; end if;
end$$;
reset role;

-- 6. Every change was audited with the actor.
do $$begin
  if (select count(*) from public.audit_events where event_type = 'store.unit_staff_granted' and actor_id = current_setting('qa.uo.ownerb')::uuid) <> 1
    or (select count(*) from public.audit_events where event_type = 'store.unit_staff_revoked' and actor_id = current_setting('qa.uo.ownerb')::uuid) <> 2
    or (select count(*) from public.audit_events where event_type = 'store.unit_staff_profile' and actor_id = current_setting('qa.uo.ownerb')::uuid) <> 1 then
    raise exception 'unit staff changes not audited exactly once each';
  end if;
  if not exists (select 1 from public.audit_events where event_type = 'store.unit_access_insert' and actor_id = current_setting('qa.uo.ownerb')::uuid) then raise exception 'trigger audit missing'; end if;
end$$;
