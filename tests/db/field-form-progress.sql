do $$
declare
  v_seller uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_store uuid := gen_random_uuid();
  v_customer uuid := gen_random_uuid();
  v_legacy_customer uuid := gen_random_uuid();
  v_older uuid := gen_random_uuid();
  v_newer uuid := gen_random_uuid();
  v_exact uuid := gen_random_uuid();
  v_legacy uuid := gen_random_uuid();
  v_opportunity uuid := gen_random_uuid();
  v_list jsonb;
begin
  insert into auth.users(id,email) values(v_seller,v_seller||'@example.invalid'),(v_other,v_other||'@example.invalid');
  insert into public.user_memberships(user_id,role) values(v_seller,'field_agent'),(v_other,'field_agent');
  insert into public.field_agents(user_id,kind,full_name) values(v_seller,'coordinator','Campo QA'),(v_other,'coordinator','Outra equipe QA');
  insert into public.stores(id,name,slug) values(v_store,'Loja campo QA','qa-rua-'||v_store);
  insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
    (v_customer,v_store,'Comprador QA','19000000091','11999999999','',v_seller),
    (v_legacy_customer,v_store,'Legado QA','19100000146','11999999999','',v_seller);
  insert into public.pre_applications(id,store_id,field_agent_id,source,full_name,cpf,phone,consent_at,created_at,status) values
    (v_older,v_store,v_seller,'equipe_rua','Comprador QA','19000000091','11999999999',now(),now()-interval '4 days','opened'),
    (v_newer,v_store,v_seller,'equipe_rua','Comprador QA','19000000091','11999999999',now(),now()-interval '3 days','converted'),
    (v_legacy,v_store,v_seller,'equipe_rua','Legado QA','19100000146','11999999999',now(),now()-interval '2 days','opened');
  insert into public.applications(store_id,customer_id,request_key,status,proposed_sale_amount_cents,proposed_entry_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at,created_at)
  values(v_store,v_customer,gen_random_uuid(),'submitted',10000,0,1,10000,current_date+30,v_seller,now(),now()-interval '2 days'),
    (v_store,v_legacy_customer,gen_random_uuid(),'submitted',10000,0,1,10000,current_date+30,v_seller,now(),now()-interval '1 day');
  insert into public.pre_applications(id,store_id,field_agent_id,source,full_name,cpf,phone,consent_at,created_at,status)
  values(v_exact,v_store,v_seller,'equipe_rua','Comprador QA','19000000091','11999999999',now(),now()-interval '1 day','opened');
  insert into public.field_opportunities(id,team_id,owner_id,full_name,phone,store_slug,interest,pre_application_id)
  values(v_opportunity,v_seller,v_seller,'Comprador QA','11999999999','qa-rua-'||v_store,'Compra QA',v_exact);
  insert into public.applications(store_id,customer_id,request_key,status,proposed_sale_amount_cents,proposed_entry_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_store,v_customer,gen_random_uuid(),'submitted',10000,0,1,10000,current_date+30,v_seller,now());

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_seller,'aal','aal2')::text,true);
  set local role authenticated;
  v_list := public.field_forms_page(25);
  if jsonb_array_length(v_list)<>4 or not exists(select from jsonb_array_elements(v_list) f
       where f->>'id'=v_exact::text and f->>'application_status'='submitted')
    or not exists(select from jsonb_array_elements(v_list) f where f->>'id'=v_legacy::text and f->>'application_status'='submitted')
    or exists(select from jsonb_array_elements(v_list) f where f->>'id' in(v_older::text,v_newer::text) and f->>'application_status' is not null) then
    raise exception 'tracking mixed standalone receipts or lost native/unambiguous progress: %',v_list;
  end if;
  if jsonb_array_length(public.field_forms_page(1))<>2 then raise exception 'pagination sentinel was not preserved'; end if;
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_other,'aal','aal2')::text,true);
  set local role authenticated;
  if public.field_forms_page(25) is distinct from '[]'::jsonb then raise exception 'an unrelated team saw seller applications'; end if;
  reset role;
end $$;
