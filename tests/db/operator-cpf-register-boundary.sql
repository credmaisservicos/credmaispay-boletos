-- requires: store-modules.sql
do $$
declare
  v_admin uuid:=current_setting('qa.sm.operator')::uuid;
  v_store_a uuid:=current_setting('qa.sm.store_a')::uuid;
  v_store_b uuid:=current_setting('qa.sm.store_b')::uuid;
  v_owner uuid:=current_setting('qa.sm.user_a')::uuid;
  v_finance uuid:=gen_random_uuid();
  v_analyst uuid:=gen_random_uuid();
  v_customer_a uuid;
  v_customer_b uuid;
  v_cpfs text[];
  v_cpf_a text;
  v_cpf_b text;
  v_offer uuid;
  v_table text;
  v_count bigint;
  v_offers jsonb;
begin
  with candidates as materialized (
    select distinct lpad((random()*100000000000)::bigint::text,11,'0') cpf from generate_series(1,2200)
  )
  select array_agg(cpf order by cpf) into v_cpfs
  from (select c.cpf from candidates c where private.valid_cpf(c.cpf)
    and not exists(select 1 from public.customers where cpf=c.cpf)
    and not exists(select 1 from public.cpf_preapprovals where cpf=c.cpf)
    and not exists(select 1 from public.cpf_restrictions where cpf=c.cpf)
    and not exists(select 1 from public.cpf_credit_limits where cpf=c.cpf)
    and not exists(select 1 from public.cpf_identity_links where c.cpf in (cpf_a,cpf_b))
    limit 2) chosen;
  if array_length(v_cpfs,1) is distinct from 2 then raise exception 'synthetic CPF fixtures unavailable'; end if;
  v_cpf_a:=v_cpfs[1];
  v_cpf_b:=v_cpfs[2];

  insert into auth.users(id,email) values
    (v_finance,v_finance||'@example.invalid'),(v_analyst,v_analyst||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values
    (v_finance,'operator','finance'),(v_analyst,'operator','analyst');
  insert into public.customers(store_id,cpf,full_name,phone,email,created_by)
    values(v_store_a,v_cpf_a,'QA Credit Register Own','','',v_owner) returning id into v_customer_a;
  insert into public.customers(store_id,cpf,full_name,phone,email,created_by)
    values(v_store_b,v_cpf_b,'QA Credit Register Outside','','',v_admin) returning id into v_customer_b;
  insert into public.cpf_credit_limits(cpf,limit_cents,reason,set_by)
    values(v_cpf_a,15000,'QA synthetic credit limit',v_admin);
  insert into public.cpf_identity_links(cpf_a,cpf_b,reason,created_by)
    values(v_cpf_a,v_cpf_b,'QA synthetic credit link',v_admin);
  insert into public.cpf_restrictions(cpf,reason,created_by)
    values(v_cpf_a,'QA synthetic restriction',v_admin);
  insert into public.cpf_preapprovals(cpf,amount_cents,max_installments,valid_until,created_by)
    values(v_cpf_a,12000,3,current_date+30,v_admin) returning id into v_offer;
  insert into public.cpf_preapprovals(cpf,amount_cents,max_installments,valid_until,created_by)
    values(v_cpf_b,11000,2,current_date+30,v_admin);

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_finance)::text,true);
  set local role authenticated;
  foreach v_table in array array['cpf_credit_limits','cpf_preapprovals','cpf_restrictions'] loop
    execute format('select count(*) from public.%I where cpf=$1',v_table) into v_count using v_cpf_a;
    if v_count<>0 then raise exception 'finance read a CPF registry: %',v_table; end if;
  end loop;
  if exists(select 1 from public.cpf_identity_links where cpf_a=v_cpf_a)
      or exists(select 1 from public.operator_preapproval_list(v_cpf_a,'active',1,50) where id=v_offer) then
    raise exception 'finance received credit registry data through a list';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_analyst)::text,true);
  foreach v_table in array array['cpf_credit_limits','cpf_preapprovals','cpf_restrictions'] loop
    execute format('select count(*) from public.%I where cpf=$1',v_table) into v_count using v_cpf_a;
    if v_count<>1 then raise exception 'analyst lost a CPF registry: %',v_table; end if;
  end loop;
  if not exists(select 1 from public.cpf_identity_links where cpf_a=v_cpf_a and cpf_b=v_cpf_b)
      or not exists(select 1 from public.operator_preapproval_list(v_cpf_a,'active',1,50) where id=v_offer and cpf=v_cpf_a) then
    raise exception 'analyst lost credit registry data';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner)::text,true);
  if exists(select 1 from public.cpf_preapprovals where id=v_offer) then
    raise exception 'store read the operator register directly';
  end if;
  v_offers:=public.store_cpf_preapproval(v_cpf_a);
  if v_offers->>'amount_cents' is distinct from '12000' or v_offers ? 'cpf' then
    raise exception 'store lost its limited offer';
  end if;
  if (select array_agg(customer_id order by customer_id) from public.store_customer_preapprovals(array[v_customer_a,v_customer_b]))
    is distinct from array[v_customer_a] then raise exception 'store limited offer crossed units or disappeared'; end if;
  reset role;
end;
$$;
