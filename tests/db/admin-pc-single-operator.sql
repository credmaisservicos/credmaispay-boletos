-- requires: store-modules.sql
-- The fixture starts with one active credit administrator and auto-distribution disabled.
do $$
declare
  v_store uuid := current_setting('qa.sm.store_a')::uuid;
  v_customer uuid := current_setting('qa.sm.customer_a')::uuid;
  v_operator uuid := current_setting('qa.sm.operator')::uuid;
  v_resubmit uuid := gen_random_uuid();
  v_single uuid := gen_random_uuid();
  v_multi uuid := gen_random_uuid();
  v_second uuid := gen_random_uuid();
begin
  insert into public.applications(id, store_id, customer_id, request_key, status, proposed_sale_amount_cents,
    proposed_installment_count, proposed_installment_cents, proposed_first_due_on, created_by, consent_at)
  values (v_single, v_store, v_customer, gen_random_uuid(), 'submitted', 10000, 1, 10000, current_date + 30, v_operator, now());
  if (select user_id from public.application_assignments where application_id = v_single) is distinct from v_operator then
    raise exception 'single active credit administrator was not assigned';
  end if;

  insert into public.applications(id, store_id, customer_id, request_key, status, proposed_sale_amount_cents,
    proposed_installment_count, proposed_installment_cents, proposed_first_due_on, created_by, consent_at)
  values (v_resubmit, v_store, v_customer, gen_random_uuid(), 'needs_information', 10000, 1, 10000, current_date + 30, v_operator, now());
  update public.applications set status = 'submitted' where id = v_resubmit;
  update public.applications set status = 'submitted' where id = v_resubmit;
  if (select count(*) from public.application_assignments where application_id = v_resubmit) <> 1 then
    raise exception 'resubmission duplicated assignment';
  end if;

  insert into auth.users(id, email) values (v_second, 'qa-single-second-' || v_second || '@example.invalid');
  insert into public.user_memberships(user_id, role, operator_role, active) values (v_second, 'operator', 'admin', true);
  insert into public.applications(id, store_id, customer_id, request_key, status, proposed_sale_amount_cents,
    proposed_installment_count, proposed_installment_cents, proposed_first_due_on, created_by, consent_at)
  values (v_multi, v_store, v_customer, gen_random_uuid(), 'submitted', 10000, 1, 10000, current_date + 30, v_operator, now());
  if (select count(*) from public.application_assignments where application_id = v_multi) <> 0 then
    raise exception 'multiple administrators caused arbitrary assignment';
  end if;
end $$;
select 'QA_ADMIN_PC_SINGLE_OPERATOR_PASS';
