-- requires: store-modules.sql
insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents,status,paid_at,paid_amount_cents)
values(current_setting('qa.sm.store_a')::uuid,current_setting('qa.sm.sale')::uuid,1,current_date-2,10000,'paid',now(),10000);
insert into public.customer_verified_contacts(cpf,phone) values('19000000001','11900000001');

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_customer uuid:=current_setting('qa.sm.customer_a')::uuid; begin
  if public.store_repurchase_list()#>>'{0,whatsapp_invite_available}' is distinct from 'false'
    or public.store_repurchase_invitation_available(v_customer) is distinct from false
    or public.store_repurchase_invitation(v_customer) is not null then raise exception 'verified phone inferred permission'; end if;
end $$;
reset role;

select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$begin
  if public.customer_set_repurchase_consent(current_setting('qa.sm.token_a'),current_setting('qa.sm.store_a')::uuid,1,0,true)<>'granted' then
    raise exception 'fixture could not grant explicit permission'; end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_b'),'aal','aal2')::text,true);
set local role authenticated;
do $$begin
  if public.store_repurchase_invitation(current_setting('qa.sm.customer_a')::uuid) is not null then raise exception 'unrelated store received invitation data'; end if;
  if public.store_repurchase_invitation_available(current_setting('qa.sm.customer_a')::uuid) is distinct from false then
    raise exception 'unrelated store received invitation availability';
  end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_customer uuid:=current_setting('qa.sm.customer_a')::uuid; begin
  if public.store_repurchase_list()#>>'{0,whatsapp_invite_available}' is distinct from 'true'
    or public.store_repurchase_invitation_available(v_customer) is distinct from true
    or public.store_repurchase_invitation(v_customer)->>'phone' is distinct from '11900000001' then
    raise exception 'authorized offer did not resolve the verified phone'; end if;
end $$;
reset role;

update public.customer_verified_contacts set phone='11900000007' where cpf='19000000001';
set local role authenticated;
do $$begin
  if public.store_repurchase_invitation(current_setting('qa.sm.customer_a')::uuid) is not null then raise exception 'number outside the customer record was accepted'; end if;
end $$;
reset role;

update public.customer_verified_contacts set phone='11900000001' where cpf='19000000001';
insert into public.customer_verified_contacts(cpf,phone) values('19000000039','11900000001');
set local role authenticated;
do $$begin
  if public.store_repurchase_invitation(current_setting('qa.sm.customer_a')::uuid) is not null then raise exception 'shared number was taken for a unique identity'; end if;
end $$;
reset role;

delete from public.customer_verified_contacts where cpf='19000000039';
insert into public.contact_optouts(cpf,channel,reason) values('19000000001','all','QA requested pause');
set local role authenticated;
do $$begin
  if public.store_repurchase_invitation(current_setting('qa.sm.customer_a')::uuid) is not null then raise exception 'global pause did not prevent invitation'; end if;
end $$;
reset role;

delete from public.contact_optouts where cpf='19000000001' and channel='all';
select set_config('request.jwt.claims','{"role":"anon"}',true);
set local role anon;
do $$begin
  if public.customer_set_repurchase_consent(current_setting('qa.sm.token_a'),current_setting('qa.sm.store_a')::uuid,1,1,false)<>'revoked' then
    raise exception 'fixture could not revoke consent'; end if;
end $$;
reset role;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.sm.user_a'),'aal','aal2')::text,true);
set local role authenticated;
do $$declare v_customer uuid:=current_setting('qa.sm.customer_a')::uuid; begin
  if public.store_repurchase_list()#>>'{0,whatsapp_invite_available}' is distinct from 'false'
    or public.store_repurchase_invitation_available(v_customer) is distinct from false
    or public.store_repurchase_invitation(v_customer) is not null then raise exception 'a previously offered action survived revocation'; end if;
end $$;
reset role;

do $$begin
  if has_function_privilege('anon','public.store_repurchase_invitation_available(uuid)','execute')
    or has_function_privilege('service_role','public.store_repurchase_invitation_available(uuid)','execute') then
    raise exception 'the availability check is accessible without an authenticated store session';
  end if;
end $$;
