-- Regressão do fechamento: confirmação explícita, período único, reabertura auditada e permissão financeira.
do $$
declare
  v_finance uuid := gen_random_uuid();
  v_analyst uuid := gen_random_uuid();
  v_month date := date_trunc('month', (now() at time zone 'America/Sao_Paulo')::date - interval '1 month')::date;
  v_result jsonb;
begin
  insert into auth.users(id,email) values(v_finance,v_finance||'@qa.invalid'),(v_analyst,v_analyst||'@qa.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_finance,'operator','finance'),(v_analyst,'operator','analyst');
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_finance,'aal','aal2')::text,true);
  set local role authenticated;

  v_result := public.close_monthly_closing(v_month,true);
  if v_result->>'status' is distinct from 'closed' or not exists(select 1 from public.operator_monthly_closings where period=v_month and status='closed') then
    raise exception 'first closing did not persist the closed period';
  end if;
  v_result := public.close_monthly_closing(v_month,true);
  if (select count(*) from public.operator_monthly_closings where period=v_month) <> 1
    or (select count(*) from public.audit_events where actor_id=v_finance and event_type='closing.closed' and details->>'period'=v_month::text) <> 1 then
    raise exception 'repeated close duplicated the period or audit event';
  end if;
  begin
    perform public.close_monthly_closing(v_month,false);
    raise exception 'unconfirmed closing was accepted';
  exception when invalid_parameter_value then null;
  end;

  v_result := public.reopen_monthly_closing(v_month,'QA correction before reconciliation');
  if v_result->>'status' is distinct from 'open'
    or not exists(select 1 from public.operator_monthly_closings where period=v_month and status='open' and reopen_reason='QA correction before reconciliation')
    or (select count(*) from public.audit_events where actor_id=v_finance and event_type='closing.reopened' and details->>'period'=v_month::text) <> 1 then
    raise exception 'reopening did not persist reason and audit history';
  end if;
  v_result := public.close_monthly_closing(v_month,true);
  if v_result->>'status' is distinct from 'closed'
    or (select count(*) from public.audit_events where actor_id=v_finance and event_type='closing.closed' and details->>'period'=v_month::text) <> 2 then
    raise exception 'reclose after explicit reopening lost the history';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_analyst,'aal','aal2')::text,true);
  begin
    perform public.close_monthly_closing(v_month,true);
    raise exception 'analyst was allowed to close a period';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.reopen_monthly_closing(v_month,'not allowed');
    raise exception 'analyst was allowed to reopen a period';
  exception when insufficient_privilege then null;
  end;
end;
$$;
select 'QA_MONTHLY_CLOSING_CONFIRMATION_PASS';
