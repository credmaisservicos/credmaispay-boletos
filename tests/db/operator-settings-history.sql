do $$
declare
  v_admin uuid := gen_random_uuid();
  v_analyst uuid := gen_random_uuid();
  v_unit uuid := gen_random_uuid();
  v_result jsonb;
  v_older jsonb;
begin
  insert into auth.users(id,email) values (v_admin,v_admin||'@example.invalid'),(v_analyst,v_analyst||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values (v_admin,'operator','admin'),(v_analyst,'operator','analyst');
  insert into public.stores(id,name,slug) values(v_unit,'Unidade QA',v_unit::text);
  insert into public.security_events(actor_id,event_type,details,created_at)
  select v_admin,'settings.changed','{"monthly_fee_cents":{"de":200,"para":300}}',now()-n*interval '1 minute'
  from generate_series(1,31) n;
  insert into public.security_events(actor_id,event_type,details)
  values(v_admin,'settings.changed','{"area":"field_commission_paid","total_cents":900}');
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values (v_unit,v_admin,'store.fees_changed','{"commission_from":500,"commission_to":700}'),
    (v_unit,v_admin,'store.credit_portfolio_changed','{"previous_cents":20000,"limit_cents":30000}'),
    (v_unit,v_admin,'installment.paid_manual','{"amount_cents":900}');

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_admin,'aal','aal2')::text,true);
  set local role authenticated;
  v_result := public.operator_settings_history(p_actor=>v_admin);
  v_older := public.operator_settings_history(p_actor=>v_admin,p_page=>2);
  if (v_result->>'count')::integer is distinct from 33 or jsonb_array_length(v_result->'items') is distinct from 30
    or jsonb_array_length(v_older->'items') is distinct from 3
    or exists(select 1 from jsonb_array_elements(v_result->'items') a join jsonb_array_elements(v_older->'items') b on a->>'id'=b->>'id') then
    raise exception 'settings history was incomplete or repeated an event between pages';
  end if;
  v_result := public.operator_settings_history(p_actor=>v_admin,p_scope=>'store');
  if (v_result->>'count')::integer is distinct from 2 or exists(select 1 from jsonb_array_elements(v_result->'items') item where item->>'unit_name' is distinct from 'Unidade QA') then
    raise exception 'unit changes or scope were lost';
  end if;
  v_result := public.operator_settings_history(p_actor=>v_analyst,p_scope=>'platform');
  if (v_result->>'count')::integer is distinct from 0 then raise exception 'operator filter was ignored'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_analyst,'aal','aal2')::text,true);
  begin
    perform public.operator_settings_history();
    raise exception 'analyst could read the administrator settings history';
  exception when insufficient_privilege then null;
  end;
end $$;
