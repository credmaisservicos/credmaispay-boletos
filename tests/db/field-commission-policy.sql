-- requires: field-goal-results.sql
insert into qa_fg_ids(key) values('commission_admin'),('commission_finance');
insert into auth.users(id,email) select id,id||'@example.invalid' from qa_fg_ids where key in('commission_admin','commission_finance');
insert into public.user_memberships(user_id,role,operator_role)
select id,'operator',case when key='commission_admin' then 'admin' else 'finance' end
from qa_fg_ids where key in('commission_admin','commission_finance');
select set_config('qa.field.policy_sale',(select s.id::text from public.sales s where s.application_id=(select id from qa_fg_ids where key='app1')),true);
update public.field_agents set active=true where user_id=(select id from qa_fg_ids where key='seller');
insert into public.field_commissions(sale_id,agent_id,kind,base_cents,rate_bps,amount_cents)
values(current_setting('qa.field.policy_sale')::uuid,(select id from qa_fg_ids where key='seller'),'sale',10000,123,123);
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_fg_ids where key='commission_finance'),'aal','aal2')::text,true);
set local role authenticated;
do $$
declare v_agent uuid:=(select id from qa_fg_ids where key='seller');
begin
  begin
    perform public.set_field_commission_policy('accepted',0,'retain');
    raise exception 'finance changed the global commission policy';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.pay_field_commissions(v_agent,123);
    raise exception 'commission before contract acceptance';
  exception when invalid_parameter_value then null;
  end;
end;
$$;
reset role;

insert into public.sale_contracts(store_id,sale_id,template_version,body,body_sha256)
select s.store_id,s.id,1,'Commission QA',encode(extensions.digest('Commission QA','sha256'),'hex')
from public.sales s where s.id=current_setting('qa.field.policy_sale')::uuid
on conflict(sale_id) do nothing;
update public.sale_contracts set status='accepted',accepted_at=now()-interval '8 days',accepted_name='Cliente QA',
  accepted_sha256=body_sha256,accepted_pdf_sha256=repeat('a',64),accepted_pdf_path=sale_id::text||'/'||gen_random_uuid()::text||'.pdf',accepted_channel='customer_session'
where sale_id=current_setting('qa.field.policy_sale')::uuid;

select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(select id from qa_fg_ids where key='commission_admin'),'aal','aal2')::text,true);
set local role authenticated;
select public.set_field_commission_policy('accepted',15,'review');
do $$
declare v_agent uuid:=(select id from qa_fg_ids where key='seller');
begin
  begin
    perform public.pay_field_commissions(v_agent,123);
    raise exception 'commission paid before the configured day';
  exception when invalid_parameter_value then null;
  end;
  perform public.set_field_commission_policy('first_installment',0,'review');
  begin
    perform public.pay_field_commissions(v_agent,123);
    raise exception 'commission paid without first-installment receipt';
  exception when invalid_parameter_value then null;
  end;
  perform public.set_field_commission_policy('accepted',7,'review');
  begin
    perform public.pay_field_commissions(v_agent,122);
    raise exception 'stale total could settle a different amount';
  exception when invalid_parameter_value then null;
  end;
  if public.pay_field_commissions(v_agent,123)->>'total_cents' is distinct from '123' then
    raise exception 'commission was not released on the configured day';
  end if;
end;
$$;
reset role;

set local role authenticated;
select public.reserve_sale_cancellation(current_setting('qa.field.policy_sale')::uuid);
select public.cancel_sale(current_setting('qa.field.policy_sale')::uuid,'Cancelamento da venda de teste');
reset role;
do $$
begin
  if not exists(select 1 from public.field_commissions where sale_id=current_setting('qa.field.policy_sale')::uuid
    and status='paid' and recovery_status='review' and paid_at is not null) then
    raise exception 'cancellation erased the receipt or failed to flag it for review';
  end if;
end;
$$;
select set_config('qa.field.paid_commission',(select id::text from public.field_commissions where sale_id=current_setting('qa.field.policy_sale')::uuid and status='paid'),true);
set local role authenticated;
select public.resolve_field_commission_cancellation(current_setting('qa.field.paid_commission')::uuid,'recovered','Devolução conferida QA');
reset role;
do $$
begin
  if not exists(select 1 from public.field_commissions where id=current_setting('qa.field.paid_commission')::uuid
    and status='paid' and recovery_status='recovered' and paid_at is not null)
    or not exists(select 1 from public.audit_events where event_type='field.commission_cancellation_resolved'
      and details->>'commission_id'=current_setting('qa.field.paid_commission')) then
    raise exception 'owner decision did not preserve the payment and record the adjustment';
  end if;
end;
$$;
