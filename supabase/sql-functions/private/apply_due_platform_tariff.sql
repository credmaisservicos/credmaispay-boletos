CREATE OR REPLACE FUNCTION private.apply_due_platform_tariff(p_on date) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_current jsonb; v_release private.platform_tariff_releases; v_reason text;
begin
  if not exists(select 1 from private.platform_tariff_releases r where r.effective_on<=p_on
    and r.applied_at is null and r.blocked_at is null) then return 'empty'; end if;
  v_current:=private.platform_tariff_values();
  select * into v_release from private.platform_tariff_releases r where r.effective_on<=p_on
    and r.applied_at is null and r.blocked_at is null for update;
  if not found then return 'empty'; end if;
  if v_current is distinct from v_release.previous_values then v_reason:='changed';
  elsif private.platform_tariffs_conflict_with_terms(v_current,v_release.next_values) then v_reason:='terms'; end if;
  if v_reason is not null then
    update private.platform_tariff_releases set blocked_at=now(),blocked_reason=v_reason where approval_id=v_release.approval_id;
    insert into public.user_notifications(user_id,store_id,event_type,href,details)
    select n.user_id,n.store_id,'fee.tariff_blocked','/loja/mensalidade',
      jsonb_build_object('store',n.details->>'store','effective_on',v_release.effective_on,'approval_id',v_release.approval_id)
    from public.user_notifications n join public.stores s on s.id=n.store_id and s.active
    join public.user_memberships m on m.user_id=n.user_id and m.active
    where n.event_type='fee.tariff_scheduled' and n.details->>'approval_id'=v_release.approval_id::text
      and ((m.role='store_admin' and (m.store_id=s.id or exists(select 1 from public.stores parent where
          parent.id=s.parent_store_id and parent.id=m.store_id and parent.active)))
        or (m.role in ('store_admin','store_staff') and exists(select 1 from public.store_branch_access l
          where l.store_id=s.id and l.user_id=m.user_id and l.role='store_admin')));
    insert into public.audit_events(event_type,details)
    values('finance.tariff_change_blocked',jsonb_build_object('request_id',v_release.approval_id,'reason',v_reason));
    return 'blocked';
  end if;
  update public.platform_settings s set
    commission_rate_bps=(v_release.next_values->>'commission_rate_bps')::integer,
    monthly_fee_cents=(v_release.next_values->>'monthly_fee_cents')::bigint,
    setup_fee_cents=(v_release.next_values->>'setup_fee_cents')::bigint,
    trial_days=(v_release.next_values->>'trial_days')::integer,
    setup_block_days=(v_release.next_values->>'setup_block_days')::integer,
    updated_by=(select q.approved_by from private.dual_approvals q where q.id=v_release.approval_id),updated_at=now()
  where s.singleton;
  update private.platform_tariff_releases set applied_at=now() where approval_id=v_release.approval_id;
  insert into public.audit_events(event_type,details)
  values('finance.tariff_change_applied',jsonb_build_object('request_id',v_release.approval_id,'effective_on',v_release.effective_on,
    'before',v_release.previous_values,'after',v_release.next_values));
  return 'applied';
end;
$$;
