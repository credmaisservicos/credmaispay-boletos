-- requires: case-followup.sql
-- The SQL runner applies all migrations first, then runs this synthetic fixture in a rolled-back transaction.
select set_config('qa.bg.item', 'cpf_receita', true);
select set_config('qa.bg.store_nonce', gen_random_uuid()::text, true);
select set_config('qa.bg.app_nonce', gen_random_uuid()::text, true);
select set_config('qa.bg.free_nonce', gen_random_uuid()::text, true);
select set_config('qa.bg.bad_nonce', gen_random_uuid()::text, true);
select set_config('qa.bg.consultation', '', true);
select set_config('qa.bg.foreign_store', gen_random_uuid()::text, true);
select set_config('qa.bg.foreign_user', gen_random_uuid()::text, true);
select set_config('qa.bg.customer', gen_random_uuid()::text, true);
select set_config('qa.bg.application', gen_random_uuid()::text, true);

insert into auth.users(id, email) values (current_setting('qa.bg.foreign_user')::uuid, 'bureau-guardrails-foreign@example.invalid');
insert into public.stores(id, name, slug) values (current_setting('qa.bg.foreign_store')::uuid, 'Bureau guardrails foreign QA', 'bg-' || current_setting('qa.bg.foreign_store'));
insert into public.user_memberships(user_id, store_id, role) values (current_setting('qa.bg.foreign_user')::uuid, current_setting('qa.bg.foreign_store')::uuid, 'store_admin');
insert into public.store_credit_balances(store_id, balance_cents) values (current_setting('qa.case.store')::uuid, 50000)
on conflict (store_id) do update set balance_cents = 50000;
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
values(current_setting('qa.bg.customer')::uuid,current_setting('qa.case.store')::uuid,'Bureau Guardrails QA','52998224725','','',current_setting('qa.case.owner')::uuid);
insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
values(current_setting('qa.bg.application')::uuid,gen_random_uuid(),current_setting('qa.case.store')::uuid,current_setting('qa.bg.customer')::uuid,10000,1,10000,current_date+30,current_setting('qa.case.owner')::uuid,now());
select set_config('qa.bg.document', '52998224725', true);

select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',current_setting('qa.case.owner'),'aal','aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store',current_setting('qa.case.store'))::text, true);
set local role authenticated;
do $$
declare first_id uuid; again_id uuid; mismatch_denied boolean := false; item_code text := current_setting('qa.bg.item'); nonce uuid := current_setting('qa.bg.store_nonce')::uuid;
begin
  first_id := public.start_store_consultation(p_document => current_setting('qa.bg.document'), p_items => array[item_code], p_cep => null, p_consent => true, p_fresh => true, p_request_nonce => nonce);
  again_id := public.start_store_consultation(p_document => current_setting('qa.bg.document'), p_items => array[item_code], p_cep => null, p_consent => true, p_fresh => true, p_request_nonce => nonce);
  if first_id <> again_id then raise exception 'store retry changed consultation id'; end if;
  if (select count(*) from public.bureau_consultations where id = first_id) <> 1 then raise exception 'store retry made another consultation'; end if;
  if (select count(*) from public.store_credit_ledger where kind = 'consulta' and consultation_id = first_id) <> 1 then raise exception 'store retry duplicated debit'; end if;
  begin
    perform public.start_store_consultation(p_document => current_setting('qa.bg.document'), p_items => array[item_code,'cenprot'], p_cep => null, p_consent => true, p_fresh => true, p_request_nonce => nonce);
  exception when invalid_parameter_value then mismatch_denied := sqlerrm = 'nonce_reutilizada';
  end;
  if not mismatch_denied then raise exception 'store nonce accepted different arguments'; end if;
  perform set_config('qa.bg.consultation', first_id::text, true);
end $$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',current_setting('qa.case.analyst'),'aal','aal2')::text, true);
select set_config('request.headers', '{}', true);
set local role authenticated;
do $$
declare first_id uuid; again_id uuid; mismatch_denied boolean := false; legacy_denied boolean := false; nonce uuid := current_setting('qa.bg.app_nonce')::uuid; app_id uuid := current_setting('qa.bg.application')::uuid;
begin
  begin
    perform public.start_operator_consultation(app_id,array[current_setting('qa.bg.item')],true);
  exception when insufficient_privilege then legacy_denied := true;
  end;
  if not legacy_denied then raise exception 'legacy operator consultation RPC bypassed the nonce'; end if;
  first_id := public.start_operator_consultation(p_application_id => app_id, p_items => array[current_setting('qa.bg.item')], p_fresh => true, p_request_nonce => nonce);
  again_id := public.start_operator_consultation(p_application_id => app_id, p_items => array[current_setting('qa.bg.item')], p_fresh => true, p_request_nonce => nonce);
  if first_id <> again_id then raise exception 'application retry changed consultation id'; end if;
  if (select count(*) from public.bureau_consultations where id = first_id) <> 1 then raise exception 'application retry made another consultation'; end if;
  begin
    perform public.start_operator_consultation(p_application_id => app_id, p_items => array['cenprot'], p_fresh => true, p_request_nonce => nonce);
  exception when invalid_parameter_value then mismatch_denied := sqlerrm = 'nonce_reutilizada';
  end;
  if not mismatch_denied then raise exception 'application nonce accepted different arguments'; end if;
end $$;
reset role;

set local role authenticated;
do $$
declare first_id uuid; again_id uuid; mismatch_denied boolean := false; purpose text := 'Análise de crédito de cliente'; nonce uuid := current_setting('qa.bg.free_nonce')::uuid;
begin
  first_id := public.start_operator_free_consultation(p_document => '52998224725', p_items => array[current_setting('qa.bg.item')], p_cep => null, p_purpose => purpose, p_consent => true, p_fresh => true, p_request_nonce => nonce);
  again_id := public.start_operator_free_consultation(p_document => '52998224725', p_items => array[current_setting('qa.bg.item')], p_cep => null, p_purpose => purpose, p_consent => true, p_fresh => true, p_request_nonce => nonce);
  if first_id <> again_id then raise exception 'free retry changed consultation id'; end if;
  if (select count(*) from public.bureau_consultations where id = first_id) <> 1 then raise exception 'free retry made another consultation'; end if;
  begin
    perform public.start_operator_free_consultation(p_document => '52998224725', p_items => array[current_setting('qa.bg.item')], p_cep => null, p_purpose => 'Arbitrary purpose', p_consent => true, p_fresh => true, p_request_nonce => current_setting('qa.bg.bad_nonce')::uuid);
    raise exception 'arbitrary purpose accepted by idempotent RPC';
  exception when invalid_parameter_value then
    if sqlerrm <> 'finalidade_invalida' then raise; end if;
  end;
  begin
    perform public.start_operator_free_consultation(p_request_nonce => nonce, p_document => '52998224725', p_items => array[current_setting('qa.bg.item')], p_cep => null, p_purpose => 'Análise de cadastro de loja', p_consent => true, p_fresh => true);
  exception when invalid_parameter_value then mismatch_denied := sqlerrm = 'nonce_reutilizada';
  end;
  if not mismatch_denied then raise exception 'free nonce accepted different arguments'; end if;
  if (select count(*) from public.bureau_consultations where id = first_id) <> 1 then raise exception 'failed purpose validation left a consultation'; end if;
end $$;
reset role;

do $$ declare denied boolean := false; begin
  begin
    insert into public.bureau_consultations (requested_by, source, document_type, document, items, item_prices, consent_at, purpose)
    values (current_setting('qa.case.analyst')::uuid, 'operator', 'cpf', current_setting('qa.bg.document'), array[current_setting('qa.bg.item')], '{"cpf_receita":{"provider":30,"store":45}}'::jsonb, now(), 'Arbitrary purpose');
  exception when check_violation then denied := true;
  end;
  if not denied then raise exception 'bureau purpose constraint accepted an arbitrary value'; end if;
end $$;

select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',current_setting('qa.case.analyst'),'aal','aal2')::text, true);
set local role authenticated;
do $$ declare consultation_id uuid := current_setting('qa.bg.consultation')::uuid; begin
  perform public.audit_bureau_consultation_access(consultation_id);
  if not exists (select 1 from public.audit_events where actor_id = auth.uid() and event_type = 'bureau.result_accessed' and details->>'consultation_id' = consultation_id::text) then raise exception 'bureau result access was not audited'; end if;
  perform public.audit_bureau_consultation_access_v2(consultation_id, 'view');
  perform public.audit_bureau_consultation_access_v2(consultation_id, 'pdf_download');
  perform public.get_bureau_consultation_result(consultation_id);
  if not exists (select 1 from public.audit_events where actor_id = auth.uid() and event_type = 'bureau.pdf_downloaded' and details->>'consultation_id' = consultation_id::text) then raise exception 'bureau PDF access was not distinguished in the audit'; end if;
  if not exists (select 1 from public.audit_events where actor_id = auth.uid() and event_type = 'bureau.result_accessed' and details->>'access_type' = 'view' and details->>'consultation_id' = consultation_id::text) then raise exception 'bureau page result was not audited'; end if;
  begin
    perform results from public.bureau_consultations where id = consultation_id;
    raise exception 'direct PostgREST result access was allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',current_setting('qa.bg.foreign_user'),'aal','aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store',current_setting('qa.bg.foreign_store'))::text, true);
set local role authenticated;
do $$ declare denied boolean := false; begin
  begin perform public.audit_bureau_consultation_access(current_setting('qa.bg.consultation')::uuid); exception when insufficient_privilege then denied := true; end;
  if not denied then raise exception 'foreign store audited/read another store bureau result'; end if;
end $$;
reset role;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
do $$
declare consultation_id uuid := current_setting('qa.bg.consultation')::uuid; first_claim boolean; second_claim boolean;
begin
  first_claim := public.claim_bureau_consultation_submission(consultation_id);
  second_claim := public.claim_bureau_consultation_submission(consultation_id);
  if not first_claim or second_claim then raise exception 'provider submission was not claimed at most once'; end if;
  if not public.mark_bureau_submission_uncertain(consultation_id) then raise exception 'uncertain provider submission was not marked'; end if;
  if not exists(select 1 from public.bureau_consultations where id=consultation_id and status='processando' and error_code='provider_submission_uncertain' and refunded_cents=0) then
    raise exception 'uncertain provider submission was refunded or finalized';
  end if;
end $$;
reset role;

-- Only an operator admin may reconcile the uncertain submission. A confirmed
-- absence refunds once and records the human decision in the audit log.
select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',current_setting('qa.case.analyst'),'aal','aal2')::text, true);
set local role authenticated;
do $$ declare denied boolean := false; begin
  begin
    perform public.resolve_bureau_submission_uncertain(current_setting('qa.bg.consultation')::uuid,'confirmed_not_submitted',null,false,true);
  exception when insufficient_privilege then denied := true;
  end;
  if not denied then raise exception 'analyst reconciled an ambiguous bureau submission'; end if;
end $$;
reset role;

update public.user_memberships set operator_role='admin' where user_id=current_setting('qa.case.analyst')::uuid and role='operator';
select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',current_setting('qa.case.analyst'),'aal','aal2')::text, true);
set local role authenticated;
do $$ declare consultation_id uuid := current_setting('qa.bg.consultation')::uuid; begin
  perform public.resolve_bureau_submission_uncertain(consultation_id,'confirmed_not_submitted',null,false,true);
  if not exists(select 1 from public.bureau_consultations where id=consultation_id and status='erro' and error_code='confirmed_not_submitted' and refunded_cents=charged_cents) then
    raise exception 'confirmed non-submission did not finish and refund the store consultation';
  end if;
  if not exists(select 1 from public.audit_events where actor_id=auth.uid() and event_type='bureau.submission_reconciled' and details->>'resolution'='confirmed_not_submitted' and details->>'consultation_id'=consultation_id::text) then
    raise exception 'bureau reconciliation was not audited';
  end if;
end $$;
reset role;
select 'QA_BUREAU_GUARDRAILS: nonce idempotency, closed purpose list, audited result reads, uncertain provider reconciliation, RLS and provider claim passed';
