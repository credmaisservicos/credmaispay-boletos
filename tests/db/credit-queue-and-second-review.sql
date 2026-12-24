-- requires: store-agenda.sql
-- requires: operator-task-queue.sql
do $$
declare
  v_store uuid := current_setting('qa.ag.store')::uuid;
  v_customer uuid := current_setting('qa.ag.customer')::uuid;
  v_owner uuid := current_setting('qa.ag.admin')::uuid;
  v_first uuid := current_setting('qa.tq.a')::uuid;
  v_second uuid := current_setting('qa.tq.b')::uuid;
  v_admin uuid := current_setting('qa.ag.operator')::uuid;
  v_waiting uuid := gen_random_uuid();
  v_priority uuid := gen_random_uuid();
  v_approved uuid := gen_random_uuid();
  v_decision uuid := gen_random_uuid();
  v_new_decision uuid := gen_random_uuid();
  v_team_admin_a uuid := gen_random_uuid();
  v_team_admin_b uuid := gen_random_uuid();
  v_claims jsonb := jsonb_build_object('role', 'authenticated', 'aal', 'aal2');
  v_admin_claims jsonb;
begin
  update public.platform_settings set auto_assign_enabled = false where singleton;
  -- Keep this concurrency fixture in team mode; the single-admin behavior has its own fixture.
  insert into auth.users(id, email) values
    (v_team_admin_a, 'qa-team-admin-a-' || v_team_admin_a || '@example.invalid'),
    (v_team_admin_b, 'qa-team-admin-b-' || v_team_admin_b || '@example.invalid');
  insert into public.user_memberships(user_id, role, operator_role, active) values
    (v_team_admin_a, 'operator', 'admin', true), (v_team_admin_b, 'operator', 'admin', true);
  insert into public.applications(id,store_id,customer_id,request_key,status,proposed_sale_amount_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,submitted_at,consent_at,
    operator_priority,customer_waiting)
  values (v_waiting,v_store,v_customer,gen_random_uuid(),'submitted',10000,1,10000,current_date+30,v_owner,now(),now(),false,true),
    (v_priority,v_store,v_customer,gen_random_uuid(),'submitted',10000,1,10000,current_date+30,v_owner,now(),now(),true,false),
    (v_approved,v_store,v_customer,gen_random_uuid(),'approved',10000,1,10000,current_date+30,v_owner,now(),now(),false,false);
  insert into public.application_decisions(id,store_id,application_id,operator_id,action,approved_sale_amount_cents,
    approved_entry_cents,approved_installment_count,approved_installment_cents,approved_addon_rate_bps,
    approved_total_installments_cents,approved_payment_frequency,valid_until,created_at)
  values (v_decision,v_store,v_approved,v_first,'approved',10000,1000,1,9000,0,9000,'monthly',current_date+2,now()-interval '1 minute');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_admin,'verified','totp',now(),now());

  perform set_config('request.jwt.claims',(v_claims || jsonb_build_object('sub',v_owner))::text,true);
  set local role authenticated;
  begin perform public.claim_next_analysis_application(); raise exception 'store member reserved the operator queue';
  exception when insufficient_privilege then null; end;
  begin perform public.credit_second_review_status(v_approved); raise exception 'store member read the second review';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',(v_claims || jsonb_build_object('sub',v_first))::text,true);
  if public.claim_next_analysis_application() is distinct from v_priority then raise exception 'priority case was not reserved'; end if;
  perform set_config('request.jwt.claims',(v_claims || jsonb_build_object('sub',v_second))::text,true);
  if public.claim_next_analysis_application() is distinct from v_waiting then raise exception 'already assigned case was returned'; end if;
  if public.claim_next_analysis_application() is not null then raise exception 'queue returned a third item'; end if;

  if exists (select 1 from public.credit_second_review_status(v_approved)) then raise exception 'second review enabled by default'; end if;
  begin perform public.set_credit_second_review_threshold(9000); raise exception 'analyst changed credit policy';
  exception when insufficient_privilege then null; end;
  v_admin_claims := v_claims || jsonb_build_object('sub',v_admin);
  perform set_config('request.jwt.claims',v_admin_claims::text,true);
  begin perform public.set_credit_second_review_threshold(9000); raise exception 'admin changed credit policy without recent MFA';
  exception when invalid_authorization_specification then null; end;
  v_admin_claims := v_admin_claims || jsonb_build_object('amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
  perform set_config('request.jwt.claims',v_admin_claims::text,true);
  perform public.set_credit_second_review_threshold(9001);
  if exists (select 1 from public.credit_second_review_status(v_approved)) then raise exception 'threshold used gross instead of financed cents'; end if;
  perform public.set_credit_second_review_threshold(9000);

  perform set_config('request.jwt.claims',(v_claims || jsonb_build_object('sub',v_first))::text,true);
  if not exists (select 1 from public.credit_second_review_status(v_approved) where not can_confirm) then raise exception 'original analyst can confirm'; end if;
  begin perform public.record_credit_second_review(v_approved,v_decision,'QA'); raise exception 'self-confirmation succeeded';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',(v_claims || jsonb_build_object('sub',v_second))::text,true);
  if not exists (select 1 from public.credit_second_review_status(v_approved) where can_confirm and decision_id=v_decision) then raise exception 'eligible analyst cannot confirm'; end if;
  perform public.record_credit_second_review(v_approved,v_decision,'Conferido');
  perform public.record_credit_second_review(v_approved,v_decision,'Repetição');
  if not exists (select 1 from public.credit_second_review_status(v_approved) where confirmed_at is not null and not can_confirm) then raise exception 'confirmation missing'; end if;
  reset role;

  if not exists (select 1 from public.application_assignments where application_id=v_priority and store_id=v_store and user_id=v_first and assigned_by=v_first) then raise exception 'queue reservation was not saved'; end if;
  if (select count(*) from public.audit_events where application_id=v_approved and event_type='application.second_review_confirmed')<>1 then raise exception 'review audit is missing or duplicated'; end if;
  if not exists (select 1 from public.application_second_reviews where decision_id=v_decision and reviewer_id=v_second and note='Conferido') then raise exception 'original review note changed'; end if;

  insert into public.application_decisions(id,store_id,application_id,operator_id,action,approved_sale_amount_cents,
    approved_entry_cents,approved_installment_count,approved_installment_cents,approved_addon_rate_bps,
    approved_total_installments_cents,approved_payment_frequency,valid_until,created_at)
  values (v_new_decision,v_store,v_approved,v_first,'approved',10000,1000,1,9000,0,9000,'monthly',current_date+2,now());
  set local role authenticated;
  begin perform public.record_credit_second_review(v_approved,v_decision,'Ficha antiga'); raise exception 'stale decision was confirmed';
  exception when invalid_parameter_value then null; end;
  if not exists (select 1 from public.credit_second_review_status(v_approved) where decision_id=v_new_decision and can_confirm) then raise exception 'new decision reused prior confirmation'; end if;
  reset role;
end $$;
