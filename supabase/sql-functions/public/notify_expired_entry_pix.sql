CREATE OR REPLACE FUNCTION public.notify_expired_entry_pix(p_limit integer DEFAULT 250) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
