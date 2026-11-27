-- requires: store-agenda.sql
with requests as (
  insert into public.applications (store_id,customer_id,request_key,protocol,status,proposed_sale_amount_cents,
    proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  select current_setting('qa.ag.store')::uuid, current_setting('qa.ag.'||case when n=501 then 'own_customer' else 'customer' end)::uuid,
    gen_random_uuid(), 'QA-TV-'||n, 'approved', 10000, 1, 10000, current_date+10,
    current_setting('qa.ag.'||case when n=501 then 'seller' else 'admin' end)::uuid, now()
  from generate_series(1,503) n
  returning id,store_id,protocol,created_by
)
insert into public.application_decisions (store_id,application_id,operator_id,action,valid_until,
  approved_sale_amount_cents,approved_entry_cents,approved_installment_count,approved_installment_cents,
  approved_addon_rate_bps,approved_total_installments_cents,approved_payment_frequency)
select store_id,id,created_by,'approved',(now() at time zone 'America/Sao_Paulo')::date-case when protocol='QA-TV-502' then 1 else 0 end,
  10000,0,1,10000,0,10000,'monthly' from requests where protocol<>'QA-TV-503';

set local role authenticated;
do $$
begin
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.admin'),'aal','aal2')::text,true);
  if public.store_approved_waiting_count()<>501 then raise exception 'full count ignored current validity or approval evidence'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.seller'),'aal','aal2')::text,true);
  if public.store_approved_waiting_count()<>1 then raise exception 'seller must only see their own approvals'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.other_admin'),'aal','aal2')::text,true);
  if public.store_approved_waiting_count()<>0 then raise exception 'another store saw approvals'; end if;
end;
$$;
reset role;
