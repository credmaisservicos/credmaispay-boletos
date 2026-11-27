-- requires: payment-method-exclusivity.sql

set constraints all deferred;
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_token text:=current_setting('qa.payments.session');
  v_other text:=repeat('Q',43);
  v_expired text:=repeat('Y',43);
  v_revoked text:=repeat('V',43);
  v_draft_application uuid:=gen_random_uuid();
  v_draft_sale uuid:=gen_random_uuid();
begin
  insert into public.customer_sessions(cpf,token_hash,expires_at,revoked_at) values
    ('19100000147',encode(extensions.digest(v_other,'sha256'),'hex'),now()+interval '1 day',null),
    ('19100000146',encode(extensions.digest(v_expired,'sha256'),'hex'),now()-interval '1 hour',null),
    ('19100000146',encode(extensions.digest(v_revoked,'sha256'),'hex'),now()+interval '1 day',now());
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_entry_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_draft_application,gen_random_uuid(),v_store,current_setting('qa.payments.customer')::uuid,
    10000,0,2,5000,current_date+30,current_setting('qa.payments.owner')::uuid,now());
  insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,installment_count,
    installment_cents,total_installments_cents,created_by)
  values(v_draft_sale,v_store,v_draft_application,10000,0,2,5000,10000,current_setting('qa.payments.owner')::uuid);
  insert into public.sale_contracts(store_id,sale_id,template_version,body,body_sha256)
  values(v_store,v_draft_sale,1,'Synthetic draft contract',
    encode(extensions.digest('Synthetic draft contract','sha256'),'hex'));
  insert into public.pix_automatic_authorizations(sale_id,store_id,environment,remote_id,status,frequency,value_cents,
    customer_id,copy_paste,expires_at,conciliation_identifier)
  values
    (v_sale,v_store,'sandbox','auth-pix-read-fixture','created','MONTHLY',5000,'cus-fixture','sensitive-qr-fixture',
      now()-interval '1 hour','private-conciliation-fixture'),
    (v_sale,v_store,'production','auth-pix-other-env-fixture','refused','MONTHLY',5000,'cus-fixture',null,null,null),
    (v_draft_sale,v_store,'sandbox','auth-pix-draft-fixture','refused','MONTHLY',5000,'cus-fixture',null,null,null);

  perform set_config('request.jwt.claims','{"role":"anon"}',true);
  set local role anon;
  if public.customer_pix_automatic_status(v_token,v_sale,'sandbox') is distinct from 'created'
    or public.customer_pix_automatic_status(v_token,v_sale,'production') is distinct from 'refused' then
    raise exception 'the read changed provider state or mixed provider environments';
  end if;
  if public.customer_pix_automatic_status(v_other,v_sale,'sandbox') is not null
    or public.customer_pix_automatic_status(v_expired,v_sale,'sandbox') is not null
    or public.customer_pix_automatic_status(v_revoked,v_sale,'sandbox') is not null
    or public.customer_pix_automatic_status(null,v_sale,'sandbox') is not null
    or public.customer_pix_automatic_status(v_token,v_draft_sale,'sandbox') is not null
    or public.customer_pix_automatic_status(v_token,gen_random_uuid(),'sandbox') is not null
    or public.customer_pix_automatic_status(v_token,v_sale,'invalid') is not null then
    raise exception 'an invalid session, foreign sale or unknown environment read the authorization';
  end if;
  if has_table_privilege('anon','public.pix_automatic_authorizations','select') then
    raise exception 'timestamp, authorization ID or QR became available directly';
  end if;
  reset role;

  update public.pix_automatic_authorizations set status='active'
  where sale_id=v_sale and remote_id='auth-pix-read-fixture';
  set local role anon;
  if public.customer_pix_automatic_status(v_token,v_sale,'sandbox') is distinct from 'active' then
    raise exception 'customer did not see the recorded active authorization';
  end if;
  reset role;

  update public.pix_automatic_authorizations set status='cancelled'
  where sale_id=v_sale and remote_id='auth-pix-read-fixture';
  set local role anon;
  if public.customer_pix_automatic_status(v_token,v_sale,'sandbox') is distinct from 'cancelled' then
    raise exception 'customer did not see the recorded cancellation';
  end if;
  reset role;
end;
$$;
set constraints all immediate;
