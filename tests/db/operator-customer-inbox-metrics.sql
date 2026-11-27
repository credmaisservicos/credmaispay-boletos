-- requires: store-delivery-isolation.sql

set local timezone='Pacific/Kiritimati';

do $$
declare
  v_owner uuid := current_setting('qa.delivery.user_a')::uuid;
  v_analyst uuid := gen_random_uuid();
  v_finance uuid := gen_random_uuid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_midnight timestamptz := v_today::timestamp at time zone 'America/Sao_Paulo';
  v_since timestamptz := now() - interval '720 hours';
  v_result jsonb;
begin
  insert into auth.users(id,email) values(v_analyst,'qa-inbox-analyst@example.invalid'),(v_finance,'qa-inbox-finance@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_analyst,'operator','analyst'),(v_finance,'operator','finance');

  if has_function_privilege('anon','public.operator_customer_inbox_metrics()','execute')
    or has_function_privilege('service_role','public.operator_customer_inbox_metrics()','execute')
    or (select prosecdef from pg_proc where oid='public.operator_customer_inbox_metrics()'::regprocedure) then
    raise exception 'inbox metrics grants or invoker mode are wrong';
  end if;
  perform set_config('request.headers','{}',true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.operator_customer_inbox_metrics();
    raise exception 'store admin saw operator metrics';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_analyst,'role','authenticated','aal','aal1')::text,true);
  begin
    perform public.operator_customer_inbox_metrics();
    raise exception 'operator without MFA saw inbox metrics';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_analyst,'role','authenticated','aal','aal2')::text,true);
  v_result := public.operator_customer_inbox_metrics();
  if v_result->'kinds' is distinct from '[{"kind":"segunda_via","count":0},{"kind":"renegociacao","count":0},{"kind":"atualizar_dados","count":0},{"kind":"duvida","count":0}]'::jsonb
    or v_result - 'days' - 'kinds' is distinct from '{"responded_count":0,"average_response_ms":null,"rating_count":0,"average_rating":null}'::jsonb then
    raise exception 'empty dashboard metrics are wrong: %',v_result;
  end if;
  reset role;

  insert into public.customer_requests(cpf,customer_name,kind,message,status,created_at,responded_at,feedback)
    select '00000000000','Cliente privado QA','segunda_via','Mensagem privada QA','answered',v_midnight,v_midnight+interval '1 minute',5
    from generate_series(1,5200);
  insert into public.customer_requests(cpf,customer_name,kind,message,status,created_at,responded_at,feedback) values
    ('00000000000','Cliente privado QA','duvida','Mensagem privada QA','closed',v_since,v_since-interval '1 second',4),
    ('00000000000','Cliente privado QA','duvida','Mensagem privada QA','answered',v_since-interval '1 millisecond',v_midnight,1);
  insert into public.customer_requests(id,cpf,customer_name,kind,message,created_at) values
    (gen_random_uuid(),'00000000000','Cliente privado QA','renegociacao','Mensagem privada QA',(v_today-13)::timestamp at time zone 'America/Sao_Paulo'),
    ('91000000-0000-4000-8000-000000000001','00000000000','Cliente privado QA','golpe','Mensagem privada QA',v_midnight-interval '1 millisecond'),
    ('91000000-0000-4000-8000-000000000002','00000000000','Cliente privado QA','nao_reconheco','Mensagem privada QA',v_midnight-interval '1 millisecond'),
    (gen_random_uuid(),'00000000000','Cliente privado QA','mudar_vencimento','Mensagem privada QA',(v_today-14)::timestamp at time zone 'America/Sao_Paulo');

  set local role authenticated;
  v_result := public.operator_customer_inbox_metrics();
  if v_result->>'responded_count' is distinct from '5201' or v_result->>'rating_count' is distinct from '5201'
    or (abs((v_result->>'average_response_ms')::numeric - 5200*60000::numeric/5201) <= 1e-9) is distinct from true
    or (abs((v_result->>'average_rating')::numeric - (5200*5+4)::numeric/5201) <= 1e-9) is distinct from true then
    raise exception 'rolling cutoff or incomplete response and ratings totals: %',v_result;
  end if;
  if jsonb_array_length(v_result->'days') is distinct from 14
    or v_result->'days'->0 is distinct from jsonb_build_object('day',v_today-13,'count',1)
    or v_result->'days'->12 is distinct from jsonb_build_object('day',v_today-1,'count',2)
    or v_result->'days'->13 is distinct from jsonb_build_object('day',v_today,'count',5200)
    or (select sum((entry->>'count')::integer) from jsonb_array_elements(v_result->'days') entry) is distinct from 5203 then
    raise exception 'calendar chart does not match the last 14 dates in São Paulo: %',v_result->'days';
  end if;
  if v_result->'kinds' is distinct from '[{"kind":"segunda_via","count":5200},{"kind":"renegociacao","count":1},{"kind":"duvida","count":1},{"kind":"golpe","count":1},{"kind":"nao_reconheco","count":1}]'::jsonb then
    raise exception 'types are incomplete, unbounded or sorted differently: %',v_result->'kinds';
  end if;
  if length(v_result::text) > 1500 or v_result::text ~ 'privad[oa]|00000000000|91000000' then
    raise exception 'inbox metrics reveal request data or exceed their bounded size';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_finance,'role','authenticated','aal','aal2')::text,true);
  if public.operator_customer_inbox_metrics() is distinct from v_result then
    raise exception 'operator finance profile lost access to inbox metrics';
  end if;
  reset role;
end;
$$;
