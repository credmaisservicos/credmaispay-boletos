-- requires: store-modules.sql
do $$
declare
  v_store uuid := current_setting('qa.sm.store_a')::uuid;
  v_owner uuid := current_setting('qa.sm.user_a')::uuid;
  v_finance uuid := gen_random_uuid();
  v_analyst uuid := gen_random_uuid();
  v_cpfs text[];
  v_cpf text;
  v_focus_cpf text;
  v_customer uuid;
  v_focus_customer uuid;
  v_latest uuid;
  v_old uuid;
  v_other_page uuid;
  v_name text := 'QA inbox ' || gen_random_uuid();
  v_data jsonb;
begin
  with candidates as materialized (
    select distinct lpad(trunc(random() * 100000000000)::bigint::text, 11, '0') cpf
    from generate_series(1, 2500)
  )
  select array_agg(cpf order by cpf) into v_cpfs
  from (
    select c.cpf from candidates c
    where private.valid_cpf(c.cpf)
      and not exists (select 1 from public.customers u where u.cpf = c.cpf)
      and not exists (select 1 from public.customer_requests r where r.cpf = c.cpf)
    limit 2
  ) usable;
  if cardinality(v_cpfs) is distinct from 2 then raise exception 'synthetic CPF fixtures unavailable'; end if;
  v_cpf := v_cpfs[1];
  v_focus_cpf := v_cpfs[2];

  insert into auth.users(id, email) values
    (v_finance, v_finance || '@example.invalid'), (v_analyst, v_analyst || '@example.invalid');
  insert into public.user_memberships(user_id, role, operator_role) values
    (v_finance, 'operator', 'finance'), (v_analyst, 'operator', 'analyst');
  insert into public.customers(store_id, cpf, full_name, phone, email, created_by)
    values (v_store, v_cpf, v_name, '11900000000', '', v_owner) returning id into v_customer;
  insert into public.customers(store_id, cpf, full_name, phone, email, created_by)
    values (v_store, v_focus_cpf, v_name || ' focus', '11900000001', '', v_owner) returning id into v_focus_customer;
  insert into public.customer_requests(cpf, customer_name, store_id, kind, message, status, created_at)
    values (v_focus_cpf, v_name || ' focus', v_store, 'duvida', 'QA focused closed request', 'closed', now() - interval '24 days') returning id into v_old;
  insert into public.customer_requests(cpf, customer_name, store_id, kind, message, status, created_at)
    values (v_cpf, v_name, v_store, 'duvida', 'QA previous closed request', 'closed', now() - interval '23 days') returning id into v_other_page;
  insert into public.customer_requests(cpf, customer_name, store_id, kind, message, status)
    values (v_cpf, v_name, v_store, 'duvida', 'QA active request', 'open') returning id into v_latest;

  perform set_config('request.jwt.claims', jsonb_build_object('role','authenticated','aal','aal2','sub',v_finance)::text, true);
  set local role authenticated;
  v_data := public.operator_customer_request_inbox('abertos', v_name, 1, 50, v_store, v_old);
  if v_data->>'count' is distinct from '1'
    or v_data#>>'{items,0,id}' is distinct from v_latest::text
    or v_data#>>'{selected,id}' is distinct from v_old::text
    or v_data#>>'{items,0,cpf}' is distinct from '***.***.***-' || right(v_cpf, 2)
    or v_data#>>'{selected,cpf}' is distinct from '***.***.***-' || right(v_focus_cpf, 2)
    or v_data->'contacts' is distinct from jsonb_build_array(jsonb_build_object('id',v_focus_customer,'phone','11900000001'))
    or position(v_cpf in v_data::text) > 0 or position(v_focus_cpf in v_data::text) > 0 then
    raise exception 'finance projection lost the selected request or returned a full CPF';
  end if;
  v_data := public.operator_customer_request_inbox('todos', v_cpf, 1, 50, v_store);
  if v_data->>'count' is distinct from '0' then raise exception 'finance search matched a structured CPF'; end if;
  v_data := public.operator_customer_request_inbox('todos', substring(v_cpf from 2 for 5), 1, 50, v_store);
  if exists (select 1 from jsonb_array_elements(v_data->'items') i where i->>'id' = v_latest::text) then
    raise exception 'finance partial search matched a structured CPF';
  end if;
  if jsonb_typeof(public.operator_customer_inbox_metrics()) is distinct from 'object' then
    raise exception 'finance metrics were unavailable';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('role','authenticated','aal','aal2','sub',v_analyst)::text, true);
  v_data := public.operator_customer_request_inbox('todos', v_cpf, 2, 1, v_store);
  if v_data->>'count' is distinct from '2' or v_data#>>'{items,0,id}' is distinct from v_other_page::text
    or v_data#>>'{items,0,cpf}' is distinct from v_cpf
    or v_data#>>'{contacts,0,id}' is distinct from v_customer::text then
    raise exception 'analyst CPF search or pagination was changed';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('role','authenticated','aal','aal1','sub',v_analyst)::text, true);
  begin
    perform public.operator_customer_request_inbox('todos', '', 1, 1, v_store, v_old);
    raise exception 'operator without MFA could read a request';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', jsonb_build_object('role','authenticated','aal','aal2','sub',v_owner)::text, true);
  begin
    perform public.operator_customer_request_inbox('todos', '', 1, 1, v_store, v_old);
    raise exception 'store actor could read the operator inbox';
  exception when insufficient_privilege then null; end;
  reset role;
end;
$$;

