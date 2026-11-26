-- requires: field-commission-policy.sql
select set_config('qa.expired.entry_sale',(select id::text from public.sales where application_id=(select id from qa_fg_ids where key='after')),true);
update public.sales set entry_cents=1000,entry_status='pending',entry_charge_method='customer_pix',
  entry_charge_id='asaas:sandbox:pay_expired_qa',entry_pix_copy_paste='expired-qa',entry_charge_expires_at=now()-interval '1 hour'
where id=current_setting('qa.expired.entry_sale')::uuid;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
begin
  if public.notify_expired_entry_pix()<>1 then raise exception 'expired entry Pix did not create a task'; end if;
  if public.notify_expired_entry_pix()<>0 then raise exception 'the same entry Pix was notified twice'; end if;
end;
$$;
reset role;
do $$
begin
  if (select count(*) from public.user_notifications where event_type='entry.pix_expired'
    and application_id=(select id from qa_fg_ids where key='after') and user_id in
    (select id from qa_fg_ids where key in ('store_user','commission_admin','commission_finance')))<>3 then
    raise exception 'store or finance missing the entry renewal notification';
  end if;
  if not exists(select 1 from public.sales where id=current_setting('qa.expired.entry_sale')::uuid
    and entry_charge_id='asaas:sandbox:pay_expired_qa' and entry_status='pending') then
    raise exception 'expiry notice altered the outstanding charge';
  end if;
end;
$$;
