-- requires: field-goal-results.sql
update public.applications set status='approved' where id in (select id from qa_fg_ids where key in ('app1','app2','draft'));
-- Use proposals with no sale. A stale approval on a completed sale must never change that sale.
update public.applications set status='sale_completed' where id=(select id from qa_fg_ids where key='app1');
insert into qa_fg_ids(key) values ('approval_today');
insert into public.applications(id,request_key,store_id,customer_id,status,proposed_sale_amount_cents,
  proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
select seed.id,gen_random_uuid(),a.store_id,a.customer_id,'approved',10000,1,10000,current_date+7,a.created_by,now()
from qa_fg_ids seed cross join public.applications a where seed.key='approval_today' and a.id=(select id from qa_fg_ids where key='draft');

insert into public.application_decisions (store_id,application_id,operator_id,action,valid_until,
  approved_sale_amount_cents,approved_entry_cents,approved_installment_count,approved_installment_cents,
  approved_addon_rate_bps,approved_total_installments_cents,approved_payment_frequency)
select a.store_id,a.id,a.created_by,'approved',(now() at time zone 'America/Sao_Paulo')::date-case when i.key='approval_today' then 0 else 1 end,
  10000,0,1,10000,0,10000,'monthly' from public.applications a join qa_fg_ids i on i.id=a.id where i.key in ('app1','draft','approval_today');

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
begin
  if public.expire_application_approvals()<>1 then raise exception 'one stale approval must expire'; end if;
  if public.expire_application_approvals()<>0 then raise exception 'expired approval was processed twice'; end if;
end;
$$;
reset role;
do $$
begin
  if not exists(select 1 from public.applications a join qa_fg_ids i on i.id=a.id where i.key='draft' and a.status='expired')
    or not exists(select 1 from public.applications a join qa_fg_ids i on i.id=a.id where i.key='approval_today' and a.status='approved')
    or not exists(select 1 from public.applications a join qa_fg_ids i on i.id=a.id where i.key='app1' and a.status='sale_completed') then
    raise exception 'expiry must respect the local due date and preserve completed sales';
  end if;
  if (select count(*) from public.user_notifications where application_id=(select id from qa_fg_ids where key='draft')
    and event_type='approval.expired' and user_id=(select id from qa_fg_ids where key='store_user'))<>1 then
    raise exception 'expiry must notify the store once';
  end if;
end;
$$;
