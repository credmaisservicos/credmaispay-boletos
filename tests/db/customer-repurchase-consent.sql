select set_config('qa.rc.owner',gen_random_uuid()::text,true);
select set_config('qa.rc.privacy_admin',gen_random_uuid()::text,true);
select set_config('qa.rc.unit_a',gen_random_uuid()::text,true);
select set_config('qa.rc.unit_b',gen_random_uuid()::text,true);
select set_config('qa.rc.unit_import',gen_random_uuid()::text,true);
select set_config('qa.rc.token_a',replace(gen_random_uuid()::text,'-','')||'rwtest12345',true);
select set_config('qa.rc.token_b',replace(gen_random_uuid()::text,'-','')||'rwtest45678',true);
select set_config('qa.rc.expired',replace(gen_random_uuid()::text,'-','')||'rwtest78901',true);
insert into auth.users(id,email) values
  (current_setting('qa.rc.owner')::uuid,'reoffer-owner@example.invalid'),
  (current_setting('qa.rc.privacy_admin')::uuid,'reoffer-privacy@example.invalid');
insert into public.stores(id,name,slug,active)
select current_setting('qa.rc.unit_'||k)::uuid,'Reoffer QA '||k,'reoffer-qa-'||current_setting('qa.rc.unit_'||k),true
from unnest(array['a','b','import']) k;
insert into public.user_memberships(user_id,store_id,role) values(current_setting('qa.rc.owner')::uuid,current_setting('qa.rc.unit_a')::uuid,'store_admin');
insert into public.user_memberships(user_id,role,operator_role) values(current_setting('qa.rc.privacy_admin')::uuid,'operator','admin');
insert into public.customers(store_id,full_name,cpf,phone,email,created_by)
select current_setting('qa.rc.unit_'||k)::uuid,'Synthetic reoffer customer','19100000971','11900000971','reoffer@example.invalid',current_setting('qa.rc.owner')::uuid
from unnest(array['a','b','import']) k;
insert into public.applications(request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
select gen_random_uuid(),c.store_id,c.id,10000,1,10000,current_date+30,c.created_by,now() from public.customers c
where c.cpf='19100000971' and c.store_id in (current_setting('qa.rc.unit_a')::uuid,current_setting('qa.rc.unit_b')::uuid);
insert into public.sales(store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by,created_at,status)
select a.store_id,a.id,10000,0,1,10000,10000,a.created_by,'2001-01-01'::timestamptz,'paid' from public.applications a
where a.store_id in (current_setting('qa.rc.unit_a')::uuid,current_setting('qa.rc.unit_b')::uuid);
insert into public.customer_sessions(cpf,token_hash,expires_at) values
  ('19100000971',encode(extensions.digest(current_setting('qa.rc.token_a'),'sha256'),'hex'),now()+interval '1 day'),
  ('19100000972',encode(extensions.digest(current_setting('qa.rc.token_b'),'sha256'),'hex'),now()+interval '1 day'),
  ('19100000971',encode(extensions.digest(current_setting('qa.rc.expired'),'sha256'),'hex'),now()-interval '1 day');

select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$
declare v_token text:=current_setting('qa.rc.token_a'); v_foreign text:=current_setting('qa.rc.token_b');
  v_a uuid:=current_setting('qa.rc.unit_a')::uuid; v_b uuid:=current_setting('qa.rc.unit_b')::uuid; v_list jsonb;
begin
  if has_function_privilege('authenticated','public.customer_set_repurchase_consent(text,uuid,integer,integer,boolean)','execute') then
    raise exception 'store credentials can directly set customer consent'; end if;
  perform public.customer_set_contact_pref(v_token,'whatsapp',true);
  v_list:=public.customer_repurchase_consents(v_token);
  if jsonb_array_length(v_list)<>2 or exists(select 1 from jsonb_array_elements(v_list) u where (u->>'allowed')::boolean or u ? 'customer_id') then
    raise exception 'prior debt permission implied offer grants or non-purchase unit leaked: %',v_list;
  end if;
  if public.customer_repurchase_consents(v_foreign) is distinct from '[]'::jsonb
    or public.customer_set_repurchase_consent(v_foreign,v_a,1,0,true)<>'unavailable'
    or public.customer_set_repurchase_consent(v_token,current_setting('qa.rc.unit_import')::uuid,1,0,true)<>'unavailable'
    or public.customer_set_repurchase_consent(current_setting('qa.rc.expired'),v_a,1,0,true)<>'invalid_session'
    or public.customer_set_repurchase_consent(v_token,v_a,2,0,true)<>'invalid' then
    raise exception 'grant accepted an unauthorized customer, unit, session or version';
  end if;
  perform public.customer_set_contact_pref(v_token,'whatsapp',false);
  if public.customer_set_repurchase_consent(v_token,v_a,1,0,true)<>'granted'
    or public.customer_set_repurchase_consent(v_token,v_a,1,0,true)<>'granted' then raise exception 'explicit authorization or safe retry failed'; end if;
  if public.customer_set_repurchase_consent(v_token,v_a,1,0,false)<>'stale' then raise exception 'stale form changed consent'; end if;
  v_list:=public.customer_repurchase_consents(v_token);
  if not exists(select 1 from jsonb_array_elements(v_list) u where u->>'store_id'=v_a::text and (u->>'allowed')::boolean and u->>'revision'='1')
    or not exists(select 1 from jsonb_array_elements(v_list) u where u->>'store_id'=v_b::text and not (u->>'allowed')::boolean) then
    raise exception 'authorization flowed to another unit: %',v_list;
  end if;
  if (public.customer_contact_prefs(v_token)->>'whatsapp')::boolean is distinct from false then raise exception 'commercial grant altered debt preference'; end if;
end $$;
reset role;

update public.stores set active=false where id=current_setting('qa.rc.unit_a')::uuid;
insert into public.contact_optouts(cpf,channel,reason) values('19100000971','all','QA requested pause');
set local role anon;
do $$
declare v_token text:=current_setting('qa.rc.token_a'); v_a uuid:=current_setting('qa.rc.unit_a')::uuid;
  v_b uuid:=current_setting('qa.rc.unit_b')::uuid; v_export jsonb;
begin
  if not exists(select 1 from jsonb_array_elements(public.customer_repurchase_consents(v_token)) u
    where u->>'store_id'=v_a::text and (u->>'allowed')::boolean and not (u->>'available')::boolean) then
    raise exception 'inactive unit hid withdrawal';
  end if;
  if public.customer_set_repurchase_consent(v_token,v_b,1,0,true)<>'unavailable' then raise exception 'global pause was ignored'; end if;
  if public.customer_set_repurchase_consent(v_token,v_a,1,1,false)<>'revoked'
    or public.customer_set_repurchase_consent(v_token,v_a,1,1,false)<>'revoked' then raise exception 'customer could not withdraw or repeat after closure'; end if;
  v_export:=public.customer_self_export(v_token)->'convites_de_recompra_whatsapp';
  if jsonb_array_length(v_export) is distinct from 2 or (v_export#>>'{0,allowed}')::boolean is distinct from true
    or (v_export#>>'{1,allowed}')::boolean is distinct from false or (v_export->0) ? 'customer_session_id' then
    raise exception 'incomplete or overexposed privacy export: %',v_export;
  end if;
  if (public.customer_self_export(current_setting('qa.rc.token_b'))->'convites_de_recompra_whatsapp') is distinct from '[]'::jsonb then
    raise exception 'foreign customer received consent history';
  end if;
end $$;
reset role;

do $$begin
  if (select count(*) from private.customer_repurchase_consent_events e join public.customer_sessions s on s.id=e.customer_session_id
    where e.store_id=current_setting('qa.rc.unit_a')::uuid and s.cpf='19100000971' and e.consent_version=1)<>2 then
    raise exception 'grant and withdrawal evidence were not bound to the customer session';
  end if;
end $$;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.rc.privacy_admin'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  if public.anonymize_customer('19100000971',null)<>'ok' then raise exception 'authorized anonymization did not run'; end if;
end $$;
reset role;
do $$begin
  if exists(select 1 from private.customer_repurchase_consent_events where store_id=current_setting('qa.rc.unit_a')::uuid) then
    raise exception 'anonymization did not remove consent evidence';
  end if;
end $$;
