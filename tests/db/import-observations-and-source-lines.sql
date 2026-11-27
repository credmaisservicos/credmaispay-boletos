-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid; v_owner uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_worker uuid:=gen_random_uuid(); v_customer uuid; v_job uuid; v_replay uuid; v_report jsonb;
  v_cpf text:=(select lpad(n::text,11,'0') from generate_series(400,499) n where private.valid_cpf(lpad(n::text,11,'0')) limit 1);
  v_note text:='Observação sintética com acento QA'; v_rows jsonb;
begin
  insert into auth.users(id,email) values(v_worker,v_worker||'@example.test');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
    values(v_worker,v_store,'store_staff','vendedor','{"clientes_importar":true,"clientes_editar":false}');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;

  v_rows:=jsonb_build_array(jsonb_build_object('cpf',v_cpf,'full_name','Cliente com notas QA','phone','11990000000','observation',v_note));
  v_job:=public.preview_store_customer_import(v_rows,true,'fill_missing','spreadsheet');
  if not exists(select 1 from public.import_rows where job_id=v_job and normalized_fields->>'observation'=v_note)
    or exists(select 1 from public.store_customer_notes where body=v_note) then raise exception 'preview did not plan the note without writing it'; end if;
  if public.apply_store_customer_import(v_job) is distinct from '{"created":1,"updated":0,"skipped":0,"rejected":0}'::jsonb then
    raise exception 'customer with an observation did not apply';
  end if;
  perform public.apply_store_customer_import(v_job);
  select id into v_customer from public.customers where store_id=v_store and cpf=v_cpf;
  if (select count(*) from public.store_customer_notes where store_id=v_store and customer_id=v_customer and body=v_note and created_by=v_owner)<>1 then
    raise exception 'customer note was omitted, duplicated or attributed to the wrong creator';
  end if;
  v_replay:=public.preview_store_customer_import(v_rows,true,'overwrite','json');
  if public.apply_store_customer_import(v_replay) is distinct from '{"created":0,"updated":0,"skipped":1,"rejected":0}'::jsonb then
    raise exception 'the same observation in a new batch was not recognized';
  end if;
  v_replay:=public.preview_store_customer_import(jsonb_build_array(jsonb_build_object('cpf',v_cpf,'observation','Outra nota QA')),true);
  if public.apply_store_customer_import(v_replay) is distinct from '{"created":0,"updated":1,"skipped":0,"rejected":0}'::jsonb then
    raise exception 'an observation-only line was not applied';
  end if;
  if (select count(*) from public.store_customer_notes where store_id=v_store and customer_id=v_customer and body in(v_note,'Outra nota QA'))<>2 then
    raise exception 'a subsequent observation replaced a previous note';
  end if;
  v_replay:=public.preview_store_customer_import(jsonb_build_array(jsonb_build_object('cpf',v_cpf,'observation',repeat('x',1001))),true);
  if (select error_codes from public.import_rows where job_id=v_replay) is distinct from array['invalid_observation'] then
    raise exception 'oversize note was truncated or accepted';
  end if;

  begin
    perform public.preview_store_product_import('[{"line":2.5,"sku":"QA-FILE-2"}]','fill_missing','spreadsheet');
    raise exception 'noninteger source line was accepted';
  exception when invalid_parameter_value then null;
  end;
  v_replay:=public.preview_store_product_import('[
    {"line":8,"name":"Produto QA de linha física","sku":"QA-FILE-1","price_cents":1000},
    {"line":42,"sku":"QA-FILE-2"}
  ]','fill_missing','spreadsheet');
  if not exists(select 1 from public.import_rows where job_id=v_replay and row_number=1 and source_line=8 and not (fields ? 'line'))
    or not exists(select 1 from public.import_rows where job_id=v_replay and row_number=2 and source_line=42) then
    raise exception 'spreadsheet position was dropped or interpreted as a catalog field';
  end if;
  select jsonb_agg(to_jsonb(e)) into v_report from public.export_store_import_errors(v_replay) e;
  if v_report is distinct from '[{"row_number":2,"source_line":42,"error_codes":["missing_new_product_fields"]}]'::jsonb
    or public.apply_store_product_import(v_replay) is distinct from '{"created":1,"updated":0,"skipped":0,"rejected":1}'::jsonb then
    raise exception 'physical line report or actual product confirmation changed: %',v_report;
  end if;
  if public.save_store_import_column_model('customers','Com observações QA','{"doc":"cpf","observacao":"observation"}') is null then
    raise exception 'observation mapping was not accepted';
  end if;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_worker,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  v_replay:=public.preview_store_customer_import(jsonb_build_array(jsonb_build_object('cpf',v_cpf,'observation','Sem autorização QA')),true);
  if (select error_codes from public.import_rows where job_id=v_replay) is distinct from array['observation_access_required'] then
    raise exception 'customer import permission bypassed the notes editor permission';
  end if;
  reset role;

  if not exists(select 1 from public.audit_events where store_id=v_store and actor_id=v_owner
     and event_type='import.customers_applied' and details->>'job_id'=v_job::text and details->>'observations_added'='1' and details::text not like '%'||v_note||'%') then
    raise exception 'note consent write lost counts or exposed the body in audit';
  end if;
end;
$$;
