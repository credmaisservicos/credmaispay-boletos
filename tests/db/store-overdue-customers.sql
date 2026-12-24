-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_owner uuid:=current_setting('qa.payments.owner')::uuid;
  v_agreement uuid:=current_setting('qa.payments.agreement')::uuid;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_days integer:=v_today-private.collection_effective_due_on(v_today-30);
  v_staff uuid:=gen_random_uuid();
  v_other uuid:=gen_random_uuid();
  v_result jsonb;
begin
  if has_function_privilege('anon','public.store_overdue_customers(text,integer,bigint,integer,boolean)','execute') then
    raise exception 'an anonymous caller can read overdue customers';
  end if;
  insert into auth.users(id,email) values(v_staff,v_staff||'@example.invalid');
  insert into public.stores(id,name,slug) values(v_other,'Outra loja QA','other-overdue-'||v_other);
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
  values(v_staff,v_store,'store_staff','vendedor','{"financeiro_ler":true,"financeiro_exportar":false}'::jsonb);
  update public.installments set due_on=v_today-30 where id=current_setting('qa.payments.installment')::uuid;
  update public.installments set agreement_id=v_agreement,due_on=v_today-40 where id=current_setting('qa.payments.installment2')::uuid;
  update public.agreements set status='active' where id=v_agreement;
  update public.agreement_installments set due_on=v_today-5 where agreement_id=v_agreement;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  v_result:=public.store_overdue_customers('GUARD',v_days,10000,99,false);
  if v_result->>'count' is distinct from '1' or v_result->>'page' is distinct from '1'
    or v_result->'rows'->0->>'overdue_days' is distinct from v_days::text or v_result->'rows'->0->>'overdue_count' is distinct from '2'
    or v_result->'rows'->0->>'overdue_cents' is distinct from '10000' then
    raise exception 'overdue aggregates included a replaced installment or ignored filters: %',v_result;
  end if;
  if public.store_overdue_customers('',v_days+1,null,1,false)->>'count' is distinct from '0'
    or public.store_overdue_customers('',v_days,10001,1,false)->>'count' is distinct from '0'
    or public.store_overdue_customers('Outro cliente',null,null,1,false)->>'count' is distinct from '0' then
    raise exception 'minimum age, amount or customer filters were ignored';
  end if;
  v_result:=public.store_overdue_customers('191.000.001-46',v_days,10000,1,true);
  if v_result->>'count' is distinct from '1' or v_result->'rows'->0 ?| array['cpf','phone','neighborhood'] then
    raise exception 'the export differs from the screen filters or exposes customer contact data';
  end if;
  perform public.record_data_export('loja/cobrancas',array['ref','dias','valor','synthetic-filter-value'],1,false,null,'{}');

  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other)::text,true);
  begin
    perform public.store_overdue_customers();
    raise exception 'foreign unit header broadened the overdue report';
  exception when insufficient_privilege then null; end;
  perform set_config('request.headers','{}',true);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_staff,'aal','aal2')::text,true);
  if public.store_overdue_customers()->>'count' is distinct from '1' then
    raise exception 'the finance reader could not load the scoped report';
  end if;
  begin
    perform public.store_overdue_customers(p_export=>true);
    raise exception 'finance reader exported without export permission';
  exception when insufficient_privilege then null; end;
  begin
    perform public.record_data_export('loja/cobrancas',array['q'],1);
    raise exception 'finance reader spoofed an authorized export';
  exception when insufficient_privilege then null; end;
  reset role;
  if not exists(select 1 from public.audit_events where store_id=v_store and actor_id=v_owner and event_type='data.exported'
    and details->>'scope'='loja/cobrancas' and details->'filters'='["dias","ref","valor"]'::jsonb and details->>'row_count'='1') then
    raise exception 'the download did not preserve its actor, scope, filter keys and row count';
  end if;
end;
$$;
