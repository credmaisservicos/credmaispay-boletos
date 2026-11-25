-- Once Asaas cancellation is confirmed, remove every stale payment instruction from the portal.
create or replace function public.invalidate_manual_payment_pix(p_reservation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid; v_installment_id uuid; v_agreement_installment_id uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select sale_id,installment_id,agreement_installment_id into v_sale_id,v_installment_id,v_agreement_installment_id
    from public.sale_payment_creations where reservation_id=p_reservation_id and kind='manual_writeoff' and expires_at>now() for update;
  if not found then raise exception 'write-off reservation expired' using errcode='22023'; end if;
  perform 1 from public.sales where id=v_sale_id for update;
  if v_installment_id is not null then
    update public.asaas_operations o set state='closed',updated_at=now() where o.kind='charge' and o.state in ('creating','created','uncertain') and o.remote_id is not null and (
      o.target_reference='installment:'||v_installment_id::text
      or (o.target_reference='bundle:'||v_sale_id::text and exists(select 1 from public.installment_bundles b where b.sale_id=v_sale_id and b.status='open' and b.installment_ids @> array[v_installment_id]::uuid[] and b.charge_id='asaas:'||o.environment||':'||o.remote_id))
      or (o.target_reference='payoff:'||v_sale_id::text and exists(select 1 from public.sale_payoffs p where p.sale_id=v_sale_id and p.status='open' and p.charge_id='asaas:'||o.environment||':'||o.remote_id)));
    update public.installments set provider_charge_id=null,pix_copy_paste=null,pix_expires_at=null,boleto_url=null,digitable_line=null
      where id=v_installment_id and sale_id=v_sale_id and status not in ('paid','cancelled');
    update public.installment_bundles set status='replaced',charge_expires_at=now() where sale_id=v_sale_id and status='open' and installment_ids @> array[v_installment_id]::uuid[];
    update public.sale_payoffs set status='replaced',charge_expires_at=now() where sale_id=v_sale_id and status='open';
  elsif v_agreement_installment_id is not null then
    update public.asaas_operations set state='closed',updated_at=now() where kind='charge' and state in ('creating','created','uncertain') and remote_id is not null and target_reference='agreement_installment:'||v_agreement_installment_id::text;
    update public.agreement_installments set pix_charge_id=null,pix_copy_paste=null,pix_expires_at=now(),boleto_url=null,digitable_line=null
      where id=v_agreement_installment_id and status='open';
  else
    update public.sales set entry_pix_copy_paste=null,entry_charge_expires_at=now() where id=v_sale_id and entry_status='pending';
  end if;
end; $$;
revoke all on function public.invalidate_manual_payment_pix(uuid) from public,anon,authenticated;
grant execute on function public.invalidate_manual_payment_pix(uuid) to service_role;
