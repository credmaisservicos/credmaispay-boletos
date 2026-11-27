-- requires: payment-method-exclusivity.sql
do $$
declare
  v_store uuid:=current_setting('qa.payments.store')::uuid;
  v_app uuid:=current_setting('qa.payments.app')::uuid;
  v_sale uuid:=current_setting('qa.payments.sale')::uuid;
  v_first uuid:=current_setting('qa.payments.installment')::uuid;
  v_second uuid:=current_setting('qa.payments.installment2')::uuid;
  v_agent uuid:=gen_random_uuid(); v_operator uuid:=gen_random_uuid();
  v_day date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_report record;
  v_legacy record;
begin
  insert into auth.users(id,email) values(v_agent,v_agent||'@example.invalid'),(v_operator,v_operator||'@example.invalid');
  insert into public.field_agents(user_id,kind,full_name) values(v_agent,'coordinator','Synthetic street seller');
  insert into public.user_memberships(user_id,role,operator_role) values(v_operator,'operator','finance');
  update public.stores set segment='otica' where id=v_store;
  update public.applications set field_agent_id=v_agent where id=v_app;
  update public.sales set created_at=(v_day-50)::timestamp at time zone 'America/Sao_Paulo' where id=v_sale;
  update public.installments set due_on=v_day-45,status='paid',paid_at=(v_day-5)::timestamp at time zone 'America/Sao_Paulo',
    paid_amount_cents=amount_cents,paid_method='manual' where id=v_first;
  update public.installments set due_on=v_day where id=v_second;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_operator,'aal','aal2')::text,true);
  set local role authenticated;
  select * into strict v_report from public.vintage_installment_defaults(v_store,'otica',v_agent);
  select * into strict v_legacy from public.vintage_report(v_store);
  if (v_report.month,v_report.sales,v_report.financed_cents,v_report.late30_cents,v_report.late60_cents,v_report.late90_cents,v_report.paid_cents)
    is distinct from (v_legacy.month,v_legacy.sales,v_legacy.financed_cents,v_legacy.late30_cents,v_legacy.late60_cents,v_legacy.late90_cents,v_legacy.paid_cents)
    or (v_report.first_observed,v_report.first_late,v_report.second_observed,v_report.second_late) is distinct from (1::bigint,1::bigint,0::bigint,0::bigint) then
    raise exception 'legacy aging changed or a due-today second installment entered the base: %',row_to_json(v_report); end if;
  if exists(select 1 from public.vintage_installment_defaults(v_store,'oficina',v_agent)) or
    exists(select 1 from public.vintage_installment_defaults(v_store,'otica',gen_random_uuid())) then raise exception 'filter did not narrow the same cohorts'; end if;
  reset role;
  update public.installments set due_on=v_day-1,status='paid',paid_at=(v_day::timestamp at time zone 'America/Sao_Paulo')-interval '1 second',
    paid_amount_cents=amount_cents,paid_method='manual' where id=v_second;
  set local role authenticated;
  select * into strict v_report from public.vintage_installment_defaults(v_store,'otica',v_agent);
  if v_report.second_observed<>1 or v_report.second_late<>0 then raise exception 'payment on the last second of the due day treated as late'; end if;
  reset role;
  update public.installments set agreement_id=current_setting('qa.payments.agreement')::uuid where id=v_second;
  set local role authenticated;
  select * into strict v_report from public.vintage_installment_defaults(v_store,'otica',v_agent);
  if v_report.second_observed<>0 or v_report.second_unverified<>1 then raise exception 'renegotiated installment was assumed to be measured'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.payments.owner'),'aal','aal2')::text,true);
  begin perform public.vintage_installment_defaults(v_store,'otica',v_agent);
    raise exception 'store account accessed operator cohort data'; exception when insufficient_privilege then null; end;
  reset role;
end;
$$;
