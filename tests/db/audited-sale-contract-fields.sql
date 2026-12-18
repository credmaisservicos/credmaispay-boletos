-- requires: contract-experience.sql
-- The earlier fixture provides an accepted sale and an operator session.
select set_config('qa.contract.reader', gen_random_uuid()::text, true);
select set_config('qa.contract.foreign_reader', gen_random_uuid()::text, true);
select set_config('qa.contract.foreign_store', gen_random_uuid()::text, true);
insert into auth.users(id,email) values
  (current_setting('qa.contract.reader')::uuid,current_setting('qa.contract.reader')||'@example.invalid'),
  (current_setting('qa.contract.foreign_reader')::uuid,current_setting('qa.contract.foreign_reader')||'@example.invalid');
insert into public.stores(id,name,slug,billing_start_on)
values(current_setting('qa.contract.foreign_store')::uuid,'Other Contract QA','contract-foreign-'||current_setting('qa.contract.foreign_store'),current_date+30);
insert into public.user_memberships(user_id,role,store_id) values
  (current_setting('qa.contract.reader')::uuid,'store_admin',current_setting('qa.contract.store')::uuid),
  (current_setting('qa.contract.foreign_reader')::uuid,'store_admin',current_setting('qa.contract.foreign_store')::uuid);

set local role authenticated;
do $$
declare
  sale uuid := current_setting('qa.contract.sale')::uuid;
  v_body text;
  v_ip text;
  v_agent text;
begin
  select c.body,c.accepted_ip,c.accepted_user_agent into strict v_body,v_ip,v_agent from public.read_audited_sale_contract(sale) c;
  if v_body is null or v_ip is distinct from '203.0.113.42' or v_agent is distinct from 'CredMaisPay Contract QA' then
    raise exception 'operator cannot read the audited contract evidence';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object(
    'sub',current_setting('qa.contract.reader'),'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.contract.store'))::text,true);
  select c.body,c.accepted_ip,c.accepted_user_agent into strict v_body,v_ip,v_agent from public.read_audited_sale_contract(sale) c;
  if v_body is null or v_ip is not null or v_agent is not null then
    raise exception 'authorized store projection has the wrong fields';
  end if;
  -- A page refresh within 10 minutes reads again without a second audit row.
  perform public.read_audited_sale_contract(sale);

  perform set_config('request.jwt.claims',jsonb_build_object(
    'sub',current_setting('qa.contract.foreign_reader'),'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.contract.foreign_store'))::text,true);
  begin
    perform public.read_audited_sale_contract(sale);
    raise exception 'other store read the private contract';
  exception when no_data_found or insufficient_privilege then
    null;
  end;
end;
$$;
reset role;

do $$
begin
  if has_function_privilege('anon', 'public.read_audited_sale_contract(uuid)', 'EXECUTE')
    or has_function_privilege('service_role', 'public.read_audited_sale_contract(uuid)', 'EXECUTE') then
    raise exception 'contract projection grants outside authenticated sessions';
  end if;
  if (select count(*) from public.audit_events e
    where e.event_type = 'contract.accessed' and e.details->>'sale_id'=current_setting('qa.contract.sale')) <> 2 then
    raise exception 'one row per authorized reader; repeat reads and the denied attempt excluded';
  end if;
end;
$$;
