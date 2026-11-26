-- Isolated fixture. Both companies have the same representative and the same partner store.
do $$
declare
  v_first uuid := gen_random_uuid();
  v_second uuid := gen_random_uuid();
  v_store uuid := gen_random_uuid();
  v_optical uuid := gen_random_uuid();
  v_customer uuid := gen_random_uuid();
  v_opportunity uuid;
  v_app uuid;
  v_pre uuid;
  v_payload jsonb := '{"cpf":"52998224725","full_name":"Representante Rua QA","phone":"11999999999","consent":true}';
  v_company_a jsonb := '{"cnpj":"12ABC34501DE35","legal_name":"Compradora A QA","address":"Rua QA, 123, SP"}';
  v_company_b jsonb := '{"cnpj":"00000000000191","legal_name":"Compradora B QA","address":"Rua QA, 456, SP"}';
  v_token text := translate(gen_random_uuid()::text, '-', '') || '12345678901';
  v_hash text := encode(extensions.digest(v_token, 'sha256'), 'hex');
  v_result jsonb;
  v_denied boolean := false;
begin
  insert into auth.users(id, email) values (v_first,v_first || '@example.invalid'), (v_second,v_second || '@example.invalid');
  insert into public.user_memberships(user_id, role) values (v_first,'field_agent'), (v_second,'field_agent');
  insert into public.field_agents(user_id, kind, full_name) values
    (v_first,'coordinator','Rua A QA'), (v_second,'coordinator','Rua B QA');
  insert into public.stores(id,name,slug,segment) values
    (v_store,'Pneus Rua QA','pneus-rua-' || v_store,'pneus'), (v_optical,'Ótica Rua QA','otica-rua-' || v_optical,'otica');
  insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
    values (v_customer,v_store,'Representante Rua QA','52998224725','11999999999','',v_first);

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_first,'aal','aal2')::text,true);
  set local role authenticated;
  if not exists (select from jsonb_array_elements(public.field_store_list()) s where s->>'slug'='pneus-rua-' || v_store and s->>'segment'='pneus') then
    raise exception 'Rua cannot discover the tire store segment';
  end if;
  v_result := public.submit_field_pre_application('otica-rua-' || v_optical, v_payload || jsonb_build_object('buyer_company',v_company_a), v_hash);
  if v_result->>'error' is distinct from 'invalid_buyer_company' then raise exception 'non-tire store accepted a company'; end if;
  v_opportunity := public.field_save_opportunity(null,v_first,'Representante Rua QA','11999999999','pneus-rua-' || v_store,'Quatro pneus para a frota','new',null,'');
  v_result := public.field_opportunity_submit(v_opportunity,'52998224725',true,v_hash,v_company_a);
  v_pre := (v_result->>'id')::uuid;
  if v_pre is null then raise exception 'business opportunity did not create a native ficha'; end if;
  reset role;

  if not exists (select from public.pre_applications p
    where p.id=v_pre and p.field_agent_id=v_first and p.source='equipe_rua' and p.buyer_company=v_company_a
      and (select pre_application_id from public.field_opportunities where id=v_opportunity)=p.id) then
    raise exception 'company ficha lost the opportunity or field attribution';
  end if;
  set local role anon;
  v_result := public.upload_session_info(v_token);
  if v_result->'company' is distinct from 'true'::jsonb or v_result ? 'buyer_company' then
    raise exception 'upload session needs only the company checklist flag';
  end if;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_second,'aal','aal2')::text,true);
  set local role authenticated;
  begin perform public.field_opportunity_submit(v_opportunity,'52998224725',true,v_hash,v_company_a);
  exception when insufficient_privilege then v_denied := true; end;
  if not v_denied then raise exception 'unrelated agent submitted another opportunity'; end if;
  v_result := public.submit_field_pre_application('pneus-rua-' || v_store, v_payload || jsonb_build_object('buyer_company',v_company_b), repeat('e',64));
  if v_result->>'id' is null then raise exception 'second company could not submit for the same representative'; end if;
  if exists (select from jsonb_array_elements(public.field_forms_page(25)) f where f->>'id'=v_pre::text) then
    raise exception 'unrelated agent sees the first company ficha';
  end if;
  reset role;

  -- Deliberately make B the newest ficha before converting A.
  update public.pre_applications set created_at=now()+interval '1 second' where id=(v_result->>'id')::uuid;
  insert into public.applications(store_id,customer_id,request_key,buyer_company,proposed_sale_amount_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values (v_store,v_customer,gen_random_uuid(),v_company_a,10000,1,10000,current_date+30,v_first,now())
  returning id into v_app;
  if (select field_agent_id from public.applications where id=v_app) is distinct from v_first
     or (select opportunity_id from public.field_opportunity_applications where application_id=v_app) is distinct from v_opportunity then
    raise exception 'company A attributed to the newer ficha of company B';
  end if;
  insert into public.applications(store_id,customer_id,request_key,proposed_sale_amount_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values (v_store,v_customer,gen_random_uuid(),10000,1,10000,current_date+30,v_first,now())
  returning id into v_app;
  if (select field_agent_id from public.applications where id=v_app) is not null then
    raise exception 'a personal application inherited a company ficha attribution';
  end if;
end $$;
