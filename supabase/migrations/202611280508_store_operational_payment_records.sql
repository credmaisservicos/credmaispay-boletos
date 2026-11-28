create function public.pay_field_commissions_with_reference(p_agent_id uuid,p_expected_total_cents bigint,p_reference text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_row public.field_commissions; v_sale public.sales; v_count integer:=0; v_total bigint:=0;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if coalesce(p_expected_total_cents,0)<=0 then raise exception 'confirmed total required' using errcode='22023'; end if;
  if length(btrim(coalesce(p_reference,''))) not between 3 and 130 then
    raise exception 'payment reference required' using errcode='22023';
  end if;
  perform 1 from public.platform_settings where singleton for share;
  for v_sale in select s.* from public.sales s where exists(
      select 1 from public.field_commissions c where c.sale_id=s.id and c.agent_id=p_agent_id and c.status='pending'
    ) order by s.id for update of s loop
    if private.field_commission_payable_at(v_sale.id)<=now() then
      for v_row in update public.field_commissions
        set status='paid',paid_method='manual',paid_at=now(),paid_by=(select auth.uid())
        where sale_id=v_sale.id and agent_id=p_agent_id and status='pending' returning *
      loop
        v_count:=v_count+1;
        v_total:=v_total+v_row.amount_cents;
        insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
        values(v_sale.store_id,v_sale.application_id,(select auth.uid()),'field.commission_marked_paid',
          jsonb_build_object('commission_id',v_row.id,'agent_id',v_row.agent_id,'amount_cents',v_row.amount_cents,'paid_method','manual','payment_reference',btrim(p_reference)));
      end loop;
    end if;
  end loop;
  if v_total<>p_expected_total_cents then raise exception 'payable commission total changed' using errcode='22023'; end if;
  return jsonb_build_object('count',v_count,'total_cents',v_total);
end;
$$;
revoke all on function public.pay_field_commissions_with_reference(uuid,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.pay_field_commissions_with_reference(uuid,bigint,text) to authenticated;

create or replace function private.create_store_credit_topup(p_amount_cents bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_id uuid;
begin
  if v_store is null or not (select private.store_can('consultas_recarregar')) then raise exception 'store access required' using errcode = '42501'; end if;
  if p_amount_cents is null or p_amount_cents not between 5000 and 1000000 then raise exception 'valor_invalido' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_store::text||':topup:'||p_amount_cents,0));
  select t.id into v_id from public.store_credit_topups t
  where t.store_id=v_store and t.amount_cents=p_amount_cents and t.status='open'
    and (t.charge_expires_at>now() or (t.charge_id is null and
      (t.created_at>=now()-interval '2 minutes' or exists(
        select 1 from public.asaas_operations o where o.store_id=v_store and o.kind='charge'
          and o.target_reference='topup:'||t.id and o.state in ('creating','created','needs_review')
      ))))
  order by t.created_at desc,t.id limit 1;
  if found then return v_id; end if;
  insert into public.store_credit_topups (store_id, amount_cents, created_by) values (v_store, p_amount_cents, (select auth.uid()))
  returning id into v_id;
  return v_id;
end; $$;

notify pgrst, 'reload schema';

create function public.operator_charge_timeline(p_charge_id text)
returns table(event text,happened_at timestamptz,amount_cents bigint,reference uuid)
language plpgsql stable security definer set search_path='' as $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if p_charge_id is null or p_charge_id !~ '^asaas:(production|sandbox):pay_[A-Za-z0-9_-]{1,80}$' then return; end if;
  return query
  with charge_sale as (
    select coalesce(s.id,i.sale_id,a.sale_id,b.sale_id,q.sale_id) as sale_id
    from public.bank_charge_history h
    left join public.sales s on h.target_kind='entry' and s.id=h.target_id and s.store_id=h.store_id
    left join public.installments i on h.target_kind='installment' and i.id=h.target_id and i.store_id=h.store_id
    left join public.agreement_installments ai on h.target_kind='agreement_installment' and ai.id=h.target_id and ai.store_id=h.store_id
    left join public.agreements a on a.id=ai.agreement_id and a.store_id=h.store_id
    left join public.installment_bundles b on h.target_kind='bundle' and b.id=h.target_id and b.store_id=h.store_id
    left join public.sale_payoffs q on h.target_kind='payoff' and q.id=h.target_id and q.store_id=h.store_id
    where h.charge_id=p_charge_id
  ), trail as (
    select w.event_type as kind,w.received_at as event_at,
      case when w.event_type in ('PAYMENT_REFUNDED','PAYMENT_PARTIALLY_REFUNDED') then e.asaas_refunded_cents
        when w.event_type in ('PAYMENT_CONFIRMED','PAYMENT_RECEIVED') then e.amount_cents end as cents,null::uuid as id
    from public.asaas_webhook_log w
    left join public.provider_webhook_events e on e.event_id=w.event_id and e.charge_id=p_charge_id
    where w.remote_id=split_part(p_charge_id,':',3) and w.event_type in ('PAYMENT_CONFIRMED','PAYMENT_RECEIVED',
      'PAYMENT_REFUND_IN_PROGRESS','PAYMENT_REFUNDED','PAYMENT_PARTIALLY_REFUNDED','PAYMENT_CHARGEBACK_REQUESTED',
      'PAYMENT_CHARGEBACK_DISPUTE','PAYMENT_AWAITING_CHARGEBACK_REVERSAL')
    union all
    select 'PAYOUT_'||upper(p.status),coalesce(p.completed_at,p.processing_started_at,p.approved_at,p.created_at),p.amount_cents,p.id
    from public.store_payouts p join charge_sale c on c.sale_id=p.sale_id
    where p.source='advance'
  )
  select t.kind,t.event_at,t.cents,t.id from trail t order by t.event_at desc limit 30;
end;
$$;
revoke all on function public.operator_charge_timeline(text) from public,anon,authenticated,service_role;
grant execute on function public.operator_charge_timeline(text) to authenticated;
notify pgrst, 'reload schema';
