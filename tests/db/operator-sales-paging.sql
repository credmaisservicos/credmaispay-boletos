create function pg_temp.qa_sales_id(p_kind text,p_number integer)
returns uuid language sql immutable strict as $$
  select ('f9060000-0000-4000-'||p_kind||'-'||lpad(p_number::text,12,'0'))::uuid;
$$;

do $$
declare
  v_store uuid := gen_random_uuid(); v_other_store uuid := gen_random_uuid();
  v_owner uuid := gen_random_uuid(); v_operator uuid := gen_random_uuid();
  v_day date := '2026-11-27';
  v_midnight timestamptz := (v_day+1)::timestamp at time zone 'America/Sao_Paulo';
  v_end_of_day timestamptz := v_midnight - interval '1 microsecond';
  v_first uuid := pg_temp.qa_sales_id('8003',5201); v_last uuid := pg_temp.qa_sales_id('8003',1);
  v_customer uuid := pg_temp.qa_sales_id('8001',5201);
  v_cpf text; v_data jsonb; v_last_row jsonb; v_ids uuid[] := '{}'; v_batch uuid[];
  v_round integer;
begin
  if not exists (
    select 1 from pg_proc
    where oid='public.operator_sales_page(date,uuid,text,date,date,text,integer,boolean,timestamptz,uuid)'::regprocedure
      and proconfig @> array['plan_cache_mode=force_custom_plan']
  ) then
    raise exception 'sales RPC does not isolate the specialized plan setting';
  end if;

  insert into auth.users(id,email) values (v_owner,v_owner||'@example.invalid'),(v_operator,v_operator||'@example.invalid');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
    values (gen_random_uuid(),v_owner,'verified','totp',now(),now()),(gen_random_uuid(),v_operator,'verified','totp',now(),now());
  insert into public.stores(id,name,slug) values (v_store,'Loja Vendas QA','vendas-qa-'||v_store),(v_other_store,'Unidade externa QA','vendas-qa-'||v_other_store);
  insert into public.user_memberships(user_id,store_id,role,operator_role)
    values (v_owner,v_store,'store_admin',null),(v_operator,null,'operator','finance');
  update public.platform_settings set max_installments=48,max_installments_by_segment='{}'::jsonb where singleton;

  -- Deliberately invalid check digit keeps these synthetic numbers outside the set of real CPFs.
  insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
    select pg_temp.qa_sales_id('8001',n),case when n=5202 then v_other_store else v_store end,
      'Cliente PAINEL QA '||n,source.digits||((digit.first_digit+1)%10)::text||'0',case when n=5201 then '11900123456' else '' end,'',v_owner
    from generate_series(1,5203) as ids(n)
    cross join lateral (select lpad(n::text,9,'0') as digits) source
    cross join lateral (
      select (sum(substring(source.digits,g,1)::int*(11-g))*10)%11%10 as first_digit from generate_series(1,9) as part(g)
    ) digit;
  select cpf into v_cpf from public.customers where id=v_customer;

  insert into public.applications(id,request_key,protocol,store_id,customer_id,status,proposed_sale_amount_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
    select pg_temp.qa_sales_id('8002',n),gen_random_uuid(),'QA-VENDAS-'||n,case when n=5202 then v_other_store else v_store end,
      pg_temp.qa_sales_id('8001',n),'sale_completed',2400,24,100,v_day-1,v_owner,now()
    from generate_series(1,5203) as ids(n);

  -- Give the referral trigger the selectivity it has on a populated database.
  analyze public.customers;
  analyze public.applications;

  insert into public.sales(id,application_id,store_id,status,sale_amount_cents,entry_cents,installment_count,
    installment_cents,total_installments_cents,created_at,created_by)
    select pg_temp.qa_sales_id('8003',n),pg_temp.qa_sales_id('8002',n),case when n=5202 then v_other_store else v_store end,
      case when n=1 then 'cancelled' else 'active' end,2400,0,24,100,2400,case when n=5203 then v_midnight else v_end_of_day end,v_owner
    from generate_series(1,5203) as ids(n);

  insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status,paid_at)
    select v_store,pg_temp.qa_sales_id('8003',n),part,case when part<13 then v_day-1 else v_day end,100,
      case part when 1 then 'paid' when 2 then 'cancelled' else 'scheduled' end,
      case when part=1 then v_end_of_day else null end
    from generate_series(5152,5201) as ids(n) cross join generate_series(1,24) as parts(part);

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_operator,'aal','aal2')::text,true);
  set local role authenticated;
  v_data := public.operator_sales_page(p_today=>v_day,p_store_id=>v_store,p_from=>v_day,p_until=>v_day,p_query=>'cliente painel qa');
  if (v_data->>'total')::integer is distinct from 5201 or jsonb_array_length(v_data->'rows') is distinct from 50
    or (v_data#>>'{rows,0,id}')::uuid is distinct from v_first then
    raise exception 'first page lost rows, scope, a last-microsecond sale or deterministic order';
  end if;
  if exists(select 1 from jsonb_array_elements(v_data->'rows') rows(item)
    where item->>'paidCount' is distinct from '1' or item->>'overdueCount' is distinct from '10'
      or item->>'openCents' is distinct from '2200' or item->>'storeName' is distinct from 'Loja Vendas QA') then
    raise exception 'sales page did not aggregate all 1200 installments across the first page';
  end if;
  perform set_config('plan_cache_mode','force_generic_plan',true);
  if public.operator_sales_page(p_today=>v_day,p_store_id=>v_store,p_from=>v_day,p_until=>v_day,p_query=>'cliente painel qa') is distinct from v_data
    or current_setting('plan_cache_mode') is distinct from 'force_generic_plan' then
    raise exception 'sales RPC changed the filtered result or session plan mode';
  end if;
  perform set_config('plan_cache_mode','auto',true);

  v_data := public.operator_sales_page(p_today=>v_day,p_store_id=>v_store,p_from=>v_day,p_until=>v_day,p_query=>'qa-vendas-',p_page=>105);
  if v_data->>'total' is distinct from '5201' or jsonb_array_length(v_data->'rows') is distinct from 1
    or (v_data#>>'{rows,0,id}')::uuid is distinct from v_last then
    raise exception 'protocol search truncated or lost its last page';
  end if;
  v_data := public.operator_sales_page(p_today=>v_day,p_store_id=>v_other_store,p_until=>v_day,p_query=>'QA-VENDAS-',p_status=>'active');
  if v_data->>'total' is distinct from '1' or v_data#>>'{rows,0,protocol}' is distinct from 'QA-VENDAS-5202' then
    raise exception 'store filter did not isolate the selected unit';
  end if;
  v_data := public.operator_sales_page(p_today=>v_day,p_store_id=>v_store,p_query=>v_cpf,p_status=>'active');
  if v_data->>'total' is distinct from '0' or jsonb_array_length(v_data->'rows') is distinct from 0 then
    raise exception 'finance used the CPF filter in the sales list';
  end if;
  v_data := public.operator_sales_page(p_today=>v_day,p_store_id=>v_store,p_query=>v_cpf,p_export=>true);
  if jsonb_array_length(v_data->'rows') is distinct from 0 then
    raise exception 'finance used the CPF filter in the sales export';
  end if;
  v_data := public.operator_finance_customer(v_customer);
  if v_data->>'cpf' is distinct from '***.***.***-'||right(v_cpf,2) or v_data->>'phone' is distinct from '11900123456'
    or strpos(v_data::text,v_cpf)>0 then
    raise exception 'finance preview lost safe contact data or exposed full CPF';
  end if;
  v_data := public.operator_sales_page(p_today=>v_day,p_store_id=>v_store,p_query=>'qa-vendas-',p_status=>'cancelled');
  if v_data->>'total' is distinct from '1' or (v_data#>>'{rows,0,id}')::uuid is distinct from v_last then
    raise exception 'cancelled filter changed semantics';
  end if;

  v_last_row := null;
  for v_round in 1..11 loop
    v_data := public.operator_sales_page(p_today=>v_day,p_store_id=>v_store,p_from=>v_day,p_until=>v_day,p_query=>'qa-vendas-',p_export=>true,
      p_after_created_at=>(v_last_row->>'created_at')::timestamptz,p_after_id=>(v_last_row->>'id')::uuid);
    select array_agg((item->>'id')::uuid order by pos) into v_batch from jsonb_array_elements(v_data->'rows') with ordinality rows(item,pos);
    if cardinality(v_batch) is distinct from (case when v_round=11 then 201 else 500 end) or v_ids && v_batch then
      raise exception 'export batch % was truncated or repeated',v_round;
    end if;
    v_ids := v_ids||v_batch;
    v_last_row := v_data->'rows'->-1;
  end loop;
  if cardinality(v_ids) is distinct from 5201 or v_ids[1] is distinct from v_first or v_ids[5201] is distinct from v_last then
    raise exception 'export did not read the full filtered result in keyset order';
  end if;
  if not public.record_data_export('operador/vendas',array['q','loja','de','ate'],cardinality(v_ids),false,v_store,
    jsonb_build_object('de',v_day,'ate',v_day)) then
    raise exception 'operator could not audit the complete filtered result';
  end if;
  reset role;
  if (select count(*) from public.audit_events where actor_id=v_operator and store_id=v_store and event_type='data.exported'
      and details->>'scope'='operador/vendas' and details->>'row_count'='5201' and details->>'full_document'='false') <> 1 then
    raise exception 'expected one audit event for the full CSV without full CPF';
  end if;

  update public.user_memberships set operator_role='analyst' where user_id=v_operator;
  set local role authenticated;
  if public.operator_sales_page(p_today=>v_day,p_store_id=>v_other_store,p_until=>v_day,p_query=>'QA-VENDAS-')->>'total' is distinct from '1' then
    raise exception 'analyst lost existing numbered-page access';
  end if;
  v_data := public.operator_sales_page(p_today=>v_day,p_store_id=>v_store,p_query=>v_cpf,p_status=>'active');
  if v_data->>'total' is distinct from '1' or (v_data#>>'{rows,0,id}')::uuid is distinct from v_first
    or (v_data#>'{rows,0}') ? 'cpf' or strpos(v_data::text,v_cpf)>0 then
    raise exception 'credit search lost the CPF filter or exposed full CPF in the sales list';
  end if;
  begin
    perform public.operator_sales_page(v_day,p_export=>true);
    raise exception 'analyst used export mode';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  begin
    perform public.operator_sales_page(v_day,p_store_id=>v_other_store);
    raise exception 'store account accessed operator report';
  exception when insufficient_privilege then null; end;
  reset role;

  if (select prosecdef from pg_proc where oid='public.operator_sales_page(date,uuid,text,date,date,text,integer,boolean,timestamptz,uuid)'::regprocedure)
    or has_function_privilege('anon','public.operator_sales_page(date,uuid,text,date,date,text,integer,boolean,timestamptz,uuid)','execute') then
    raise exception 'operator sales RPC can bypass RLS or is executable anonymously';
  end if;
end;
$$;
