do $$
declare
  v_admin uuid:=gen_random_uuid(); v_finance uuid:=gen_random_uuid(); v_owner uuid:=gen_random_uuid();
  v_idle uuid:=gen_random_uuid(); v_recent uuid:=gen_random_uuid(); v_unknown uuid:=gen_random_uuid();
  v_customer uuid:=gen_random_uuid(); v_application uuid:=gen_random_uuid();
  v_status jsonb; v_claims jsonb;
begin
  insert into auth.users(id,email) values (v_admin,v_admin||'@example.invalid'),(v_finance,v_finance||'@example.invalid'),
    (v_owner,v_owner||'@example.invalid');
  insert into public.stores(id,name,slug,created_at,responsible_email,person_type,cnpj,payout_method,payout_destination,payout_pix_key_type)
  values (v_idle,'Inativa no credenciamento QA',v_idle::text,now()-interval '10 days',v_owner||'@example.invalid','pj','11222333000181','pix','11222333000181','CNPJ'),
    (v_recent,'Atividade recente QA',v_recent::text,now()-interval '10 days',null,'pj',null,null,null,null),
    (v_unknown,'Credenciamento sem data QA',v_unknown::text,now()-interval '20 days',null,'pj',null,null,null,null);
  insert into public.user_memberships(user_id,role,store_id,operator_role) values
    (v_admin,'operator',null,'admin'),(v_finance,'operator',null,'finance'),(v_owner,'store_admin',v_idle,null);
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_owner,'verified','totp',now(),now());
  insert into public.store_signup_requests(store_id,data,status,origin,reviewed_at,reviewed_by,submitted_at)
  values(v_idle,'{}','approved','site',now()-interval '8 days',v_admin,now()-interval '10 days'),
    (v_recent,'{}','approved','site',now()-interval '8 days',v_admin,now()-interval '10 days');
  insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
  values(v_customer,v_recent,'Cliente QA','19100000146','','',v_admin);
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,
    proposed_installment_cents,proposed_first_due_on,created_by,consent_at,submitted_at,created_at)
  values(v_application,gen_random_uuid(),v_recent,v_customer,10000,1,10000,current_date,v_admin,now()-interval '1 day',now()-interval '1 day',now()-interval '1 day');
  v_claims:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_admin);
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  v_status:=public.operator_store_onboarding_status(v_idle);
  if v_status->>'mfa_verified' is distinct from 'true' or v_status->>'payout_verified' is distinct from 'true'
    or v_status->>'idle' is distinct from 'true' or v_status->>'first_sale_at' is not null
    or v_status ?| array['responsible_email','payout_destination'] then raise exception 'operator checklist lacked verified evidence'; end if;
  v_status:=public.operator_store_onboarding_status(v_recent);
  if v_status->>'first_application_at' is null or v_status->>'idle' is distinct from 'false' or
    public.operator_store_onboarding_status(v_unknown)->>'idle' is distinct from 'false' then raise exception 'inactive state ignored the progress date'; end if;
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{sub}',to_jsonb(v_owner::text))::text,true);
  if public.operator_store_onboarding_status(v_idle) is not null or has_function_privilege('authenticated','public.notify_idle_store_onboarding()','execute') then
    raise exception 'store session inspected operator onboarding evidence or could create alerts';
  end if;
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.notify_idle_store_onboarding()<>1 then raise exception 'the seven-day scan did not notify exactly one store'; end if;
  if public.notify_idle_store_onboarding()<>0 then raise exception 'the same inactivity milestone was notified again'; end if;
  reset role;
  if (select count(*) from public.user_notifications n
    where n.event_type='store.onboarding_idle' and n.store_id=v_idle and n.user_id=v_admin
      and n.href='/operador/lojas/'||v_idle||'?aba=config')<>1
    or exists(select 1 from public.user_notifications n where n.event_type='store.onboarding_idle' and n.user_id in (v_owner,v_finance)) then
    raise exception 'alert leaked outside operator admins or pointed to the wrong tab';
  end if;
  insert into public.sales(store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
  values(v_recent,v_application,10000,0,1,10000,10000,v_admin);
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  if public.operator_store_onboarding_status(v_recent)->>'first_sale_at' is null then
    raise exception 'first sale did not reach the operator checklist';
  end if;
  reset role;
end;
$$;
