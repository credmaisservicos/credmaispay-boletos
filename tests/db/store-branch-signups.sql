-- Branch invitations keep customer data per store, copy only the payout destination, and apply fee overrides at approval.
do $$declare k text; begin
  for k in select unnest(array['op','parent','branch','customer']) loop
    perform set_config('qa.branch.' || k, gen_random_uuid()::text, true);
  end loop;
end$$;
insert into auth.users(id,email) select current_setting('qa.branch.'||k)::uuid, current_setting('qa.branch.'||k)||'@example.invalid'
from unnest(array['op','parent','branch','customer']) k;
insert into public.stores(id,name,slug,segment) values
  (current_setting('qa.branch.parent')::uuid,'Ótica principal QA','branch-parent-'||current_setting('qa.branch.parent'),'otica');
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.branch.op')::uuid,'operator','admin');
insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
values(gen_random_uuid(),current_setting('qa.branch.op')::uuid,'verified','totp',now(),now());
insert into public.user_memberships(user_id,store_id,role) values(current_setting('qa.branch.parent')::uuid,current_setting('qa.branch.parent')::uuid,'store_admin');
select set_config('qa.branch.token', '12345678901234567890123456789012', true);
select set_config('qa.branch.token_hash', private.signup_token_hash(current_setting('qa.branch.token')), true);
select set_config('qa.branch.commerce_token', 'abcdefghijklmnopqrstuvwx12345678', true);
select set_config('qa.branch.commerce_token_hash', private.signup_token_hash(current_setting('qa.branch.commerce_token')), true);

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.branch.op'),'role','authenticated','aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
set local role authenticated;
select public.set_store_payout_destination(current_setting('qa.branch.parent')::uuid,'pix','principal@example.invalid','EMAIL');
select set_config('qa.branch.invite',public.create_targeted_store_signup_invite(
  current_setting('qa.branch.token_hash'),'Ótica Taipas',7,
  'taipas@example.invalid','otica',null,current_setting('qa.branch.parent')::uuid,null,null,null)::text,true);
reset role;

select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$declare j jsonb; rejected boolean:=false; begin
  j:=public.store_signup_invite_status(current_setting('qa.branch.token'));
  if j->>'segment'<>'otica' or j->>'sharedPayout'<>'true' or j ? 'targetEmail' then raise exception 'public invite status disclosed wrong data: %',j; end if;
  begin perform public.submit_store_signup(current_setting('qa.branch.token'),jsonb_build_object('name','Taipas QA','responsible_email','wrong@example.invalid'));
  exception when invalid_parameter_value then rejected:=sqlerrm='invite email mismatch'; end;
  if not rejected then raise exception 'targeted invite accepted a different email'; end if;
end$$;
reset role;

-- Approval is transactional: the new store links to the parent, inherits its current Pix destination, and retains its own identity.
update public.store_signup_invites set used_at=now() where id=current_setting('qa.branch.invite')::uuid;
with request as (
  insert into public.store_signup_requests(invite_id,data) values(
    current_setting('qa.branch.invite')::uuid,
    jsonb_build_object('name','Ótica Taipas QA','person_type','pj','cnpj','11222333000181','legal_name','Ótica Taipas QA Ltda',
      'segment','otica','responsible_name','Responsável QA','responsible_cpf','52998224725','responsible_phone','11999990000',
      'responsible_email','taipas@example.invalid','phone','1133330000','email','taipas@example.invalid','postal_code','02801000',
      'address_line','Avenida QA','address_number','7353','neighborhood','Brasilândia','city','São Paulo','state','SP')) returning id
) select set_config('qa.branch.request',id::text,true) from request;

select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.branch.op'),'role','authenticated','aal','aal2',
  'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))))::text,true);
set local role authenticated;
select set_config('qa.branch.store',public.approve_store_signup(current_setting('qa.branch.request')::uuid,'branch-taipas-qa')::text,true);
select public.assign_store_membership(current_setting('qa.branch.customer')::uuid,current_setting('qa.branch.store')::uuid,'store_admin');
reset role;
do $$begin
  if not exists(select 1 from public.stores s join public.stores p on p.id=s.parent_store_id
    where s.id=current_setting('qa.branch.store')::uuid and p.id=current_setting('qa.branch.parent')::uuid
      and s.payout_method=p.payout_method and s.payout_destination=p.payout_destination and s.payout_pix_key_type=p.payout_pix_key_type) then
    raise exception 'branch approval did not inherit the active parent Pix destination';
  end if;
end$$;
set local role authenticated;
do $$begin
  begin
    perform public.set_store_payout_destination(current_setting('qa.branch.parent')::uuid,'pix','nova-chave@example.invalid','EMAIL');
    raise exception 'legacy setter bypassed Pix change approval';
  exception when sqlstate 'P0D03' then null;
  end;
end$$;
reset role;
-- Exercise the propagation trigger in isolation. The complete approval-to-activation path has its own fixture.
update public.stores set payout_destination='nova-chave@example.invalid' where id=current_setting('qa.branch.parent')::uuid;
do $$begin
  begin
    update public.stores set payout_method='transfer',payout_destination='asaas-wallet-qa',payout_pix_key_type=null
    where id=current_setting('qa.branch.parent')::uuid;
    raise exception 'parent switched away from Pix while a branch remained linked';
  exception when invalid_parameter_value then
    if sqlerrm not like 'parent store must retain%' then raise; end if;
  end;
end$$;
set local role authenticated;
do $$declare rejected boolean:=false; begin
  if not exists(select 1 from public.stores b
    cross join lateral public.store_payout_account(b.id) branch_account
    cross join lateral public.store_payout_account(b.parent_store_id) parent_account
    where b.id=current_setting('qa.branch.store')::uuid and b.parent_store_id=current_setting('qa.branch.parent')::uuid
      and branch_account.payout_destination='nova-chave@example.invalid'
      and branch_account.payout_destination=parent_account.payout_destination
      and branch_account.payout_method=parent_account.payout_method
      and branch_account.payout_pix_key_type=parent_account.payout_pix_key_type) then
    raise exception 'parent Pix change did not propagate to the branch';
  end if;
  begin perform public.set_store_payout_destination(current_setting('qa.branch.store')::uuid,'pix','chave-indevida@example.invalid','EMAIL');
  exception when invalid_parameter_value then rejected:=sqlerrm='branch payout is inherited from its parent store'; end;
  if not rejected then raise exception 'branch accepted an independent payout destination'; end if;
end$$;
reset role;
insert into public.customers(store_id,full_name,cpf,phone,email,created_by) values
  (current_setting('qa.branch.parent')::uuid,'Cliente Matriz QA','11111111111','','',current_setting('qa.branch.parent')::uuid),
  (current_setting('qa.branch.store')::uuid,'Cliente Filial QA','22222222222','','',current_setting('qa.branch.customer')::uuid);
select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.branch.customer'),'role','authenticated')::text,true);
set local role authenticated;
do $$begin
  if (select count(*) from public.customers)<>1 or not exists(select 1 from public.customers where full_name='Cliente Filial QA') then
    raise exception 'branch login can see another store customer or cannot see its own';
  end if;
  if (select private.current_store_id())<>current_setting('qa.branch.store')::uuid then raise exception 'branch login was not assigned to the branch store'; end if;
end$$;
reset role;

-- The general commerce invitation pins the chosen segment and zeros merchant commission/monthly fee as part of approval.
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.branch.op'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
select set_config('qa.branch.commerce_invite',public.create_targeted_store_signup_invite(
  current_setting('qa.branch.commerce_token_hash'),'Loja Eduardo',7,
  null,'outro','Comércio variado',null,0,0,0)::text,true);
reset role;
with request as (
  insert into public.store_signup_requests(invite_id,data) values(
    current_setting('qa.branch.commerce_invite')::uuid,
    jsonb_build_object('name','Comércio Eduardo QA','person_type','pj','cnpj','11444777000161','legal_name','Comércio Eduardo QA Ltda',
      'segment','otica','segment_other','','responsible_name','Responsável QA','responsible_cpf','52998224725','responsible_phone','11999990000',
      'responsible_email','eduardo@example.invalid','phone','1133330000','email','eduardo@example.invalid','postal_code','01001000',
      'address_line','Rua QA','address_number','1','neighborhood','Centro','city','São Paulo','state','SP')) returning id
) select set_config('qa.branch.commerce_request',id::text,true) from request;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.branch.op'),'role','authenticated','aal','aal2')::text,true);
set local role authenticated;
select set_config('qa.branch.commerce_store',public.approve_store_signup(current_setting('qa.branch.commerce_request')::uuid,'commerce-eduardo-qa')::text,true);
reset role;
do $$begin
  if not exists(select 1 from public.stores where id=current_setting('qa.branch.commerce_store')::uuid
    and segment='outro' and segment_other='Comércio variado' and commission_rate_bps=0 and monthly_fee_cents=0 and setup_fee_cents=0 and parent_store_id is null) then
    raise exception 'commerce approval did not pin segment and fee exemptions';
  end if;
end$$;
update public.stores set billing_start_on=current_date where id=current_setting('qa.branch.commerce_store')::uuid;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
select public.generate_monthly_fees();
reset role;
do $$begin
  if exists(select 1 from public.store_fees where store_id=current_setting('qa.branch.commerce_store')::uuid) then
    raise exception 'zero-fee commerce store received a monthly or setup fee';
  end if;
end$$;
