alter table public.sales add column entry_pix_expiry_notified_for text;
create index sales_expired_entry_pix_idx on public.sales(entry_charge_expires_at,id)
  where status='active' and entry_status='pending' and entry_charge_id is not null
    and entry_pix_copy_paste is not null and coalesce(entry_charge_method,'customer_pix') in ('customer_pix','store_pix')
    and entry_pix_expiry_notified_for is distinct from entry_charge_id;

alter table public.user_notifications drop constraint user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check check (event_type = any (array[
  'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information', 'payout.created',
  'payout.failed', 'payment.review', 'agreement.created', 'fee.created', 'sale.cancelled', 'support.message', 'store.payout_changed',
  'document.flagged', 'collection.promise_broken', 'upload.received', 'sale.completed', 'contract.accepted', 'customer.request',
  'pre_application.received', 'application.message', 'sale.cancellation_requested', 'sale.cancellation_decided', 'announcement.new',
  'task.due', 'material.new', 'approval.expiring', 'approval.expired', 'agreement.proposal_accepted', 'application.transferred', 'board.post',
  'customer.rating', 'lgpd.request', 'lgpd.due', 'sensitive.action', 'customer.unrecognized', 'payout.completed', 'credit.low_balance',
  'fee.block_warning', 'agreement.offer_requested', 'store.signup_submitted', 'preapproval.expiring', 'entry.pix_expired']));

create function public.notify_expired_entry_pix(p_limit integer default 250)
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_row record;
  v_details jsonb;
  v_count integer:=0;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  for v_row in
    select s.id,s.store_id,s.application_id,s.entry_charge_id,s.entry_charge_expires_at,a.protocol
    from public.sales s join public.applications a on a.id=s.application_id
    where s.status='active' and s.entry_status='pending' and s.entry_charge_id is not null
      and s.entry_pix_copy_paste is not null and coalesce(s.entry_charge_method,'customer_pix') in ('customer_pix','store_pix')
      and s.entry_charge_expires_at<=now() and s.entry_pix_expiry_notified_for is distinct from s.entry_charge_id
      and not exists(select 1 from public.sale_payment_creations c where c.sale_id=s.id and c.expires_at>now())
      and not private.customer_payment_proof_pending(s.id)
    order by s.entry_charge_expires_at,s.id
    limit least(500,greatest(1,coalesce(p_limit,250))) for update of s skip locked
  loop
    v_details:=jsonb_build_object('protocol',v_row.protocol,'expired_at',v_row.entry_charge_expires_at);
    perform private.notify_store(v_row.store_id,'entry.pix_expired','/loja/solicitacoes/'||v_row.application_id,v_row.application_id,v_details);
    insert into public.user_notifications(user_id,store_id,application_id,event_type,href,details)
    select distinct m.user_id,v_row.store_id,v_row.application_id,'entry.pix_expired',
      '/operador/solicitacoes/'||v_row.application_id,v_details
    from public.user_memberships m
    where m.active and m.role='operator' and coalesce(m.operator_role,'admin') in ('admin','finance');
    update public.sales set entry_pix_expiry_notified_for=v_row.entry_charge_id where id=v_row.id;
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.notify_expired_entry_pix(integer) from public,anon,authenticated;
grant execute on function public.notify_expired_entry_pix(integer) to service_role;
