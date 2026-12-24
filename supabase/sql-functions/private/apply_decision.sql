CREATE OR REPLACE FUNCTION private.apply_decision(p_application_id uuid, p_action text, p_reason text, p_approved_sale_amount_cents bigint, p_approved_entry_cents bigint, p_approved_installment_count integer, p_approved_addon_rate_bps integer, p_valid_until date, p_actor uuid, p_automatic boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_application public.applications;
  v_status text;
  v_total_installments_cents bigint;
  v_installment_cents bigint;
  v_cpf text;
  v_limit bigint;
  v_open bigint;
  v_new bigint;
  v_store_limit bigint;
begin
  if p_action not in ('approved', 'rejected', 'needs_information') then
    raise exception 'invalid decision' using errcode = '22023';
  end if;
  if p_action in ('rejected', 'needs_information') and length(trim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  if p_action = 'approved' and (
    coalesce(p_approved_sale_amount_cents, 0) <= 0
    or coalesce(p_approved_entry_cents, -1) < 0
    or coalesce(p_approved_entry_cents, 0) >= coalesce(p_approved_sale_amount_cents, 0)
    or coalesce(p_approved_installment_count, 0) not between 1 and 48
    or coalesce(p_approved_addon_rate_bps, -1) not between 0 and 10000
    or p_valid_until is null or p_valid_until < (now() at time zone 'America/Sao_Paulo')::date
  ) then
    raise exception 'approved terms are incomplete or invalid' using errcode = '22023';
  end if;

  select * into v_application from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status not in ('submitted', 'in_review') then
    raise exception 'application cannot be reviewed from current status' using errcode = '22023';
  end if;
  if p_action = 'approved' and p_approved_sale_amount_cents > v_application.proposed_sale_amount_cents then
    raise exception 'approved sale amount cannot exceed the proposal' using errcode = '22023';
  end if;
  if p_action = 'approved' then
    if v_application.buyer_company is null then
      select cpf into v_cpf from public.customers where id=v_application.customer_id;
      if v_cpf is not null then
        -- Serialize decisions across every store for this CPF, including unconverted approvals.
        perform pg_advisory_xact_lock(hashtextextended('cpf-credit:'||v_cpf,0));
        select limit_cents into v_limit from public.cpf_credit_limits where cpf=v_cpf;
        if found then
          v_open:=private.open_principal_for_cpf(v_cpf,v_application.id);
          v_new:=p_approved_sale_amount_cents-p_approved_entry_cents;
          if v_open+v_new>v_limit and (p_automatic or length(trim(coalesce(p_reason,''))) not between 3 and 500) then
            raise exception 'credit limit justification required' using errcode='P0L01';
          end if;
        end if;
      end if;
    end if;
    perform pg_advisory_xact_lock(hashtextextended('store-credit:'||v_application.store_id,0));
    if p_automatic then
      select credit_portfolio_limit_cents into v_store_limit from public.stores where id=v_application.store_id;
      if v_store_limit is not null and private.open_financed_principal(null,v_application.store_id,v_application.id)
        + p_approved_sale_amount_cents-p_approved_entry_cents>v_store_limit then
        raise exception 'store credit portfolio ceiling exceeded' using errcode='P0L02';
      end if;
    end if;
    v_total_installments_cents := (p_approved_sale_amount_cents - p_approved_entry_cents)
      + p_approved_installment_count::bigint
        * round(p_approved_sale_amount_cents::numeric * p_approved_addon_rate_bps / 10000)::bigint;
    v_installment_cents := ceil(v_total_installments_cents::numeric / p_approved_installment_count)::bigint;
  end if;

  v_status := case p_action
    when 'approved' then 'approved'
    when 'rejected' then 'rejected'
    else 'needs_information'
  end;
  insert into public.application_decisions (
    store_id, application_id, operator_id, action, reason, approved_sale_amount_cents,
    approved_entry_cents, approved_installment_count, approved_installment_cents,
    approved_payment_frequency, approved_addon_rate_bps, approved_total_installments_cents,
    pricing_version, valid_until
  ) values (
    v_application.store_id, p_application_id, p_actor, p_action, nullif(trim(p_reason), ''),
    p_approved_sale_amount_cents, p_approved_entry_cents, p_approved_installment_count,
    v_installment_cents, case when p_action = 'approved' then v_application.proposed_payment_frequency end,
    p_approved_addon_rate_bps, v_total_installments_cents, 1, p_valid_until
  );
  update public.applications set status = v_status, updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, p_actor, 'application.' || p_action,
    jsonb_build_object('valid_until', p_valid_until, 'payment_frequency', v_application.proposed_payment_frequency,
      'addon_rate_bps', p_approved_addon_rate_bps, 'pricing_version', 1,
      'total_installments_cents', v_total_installments_cents, 'automatic', p_automatic)
    || case when v_open+v_new>v_limit then jsonb_build_object('cpf_limit',jsonb_build_object(
      'limit_cents',v_limit,'open_cents',v_open,'new_cents',v_new,'reason',trim(p_reason))) else '{}'::jsonb end);
  insert into public.user_notifications (user_id, store_id, application_id, event_type)
  select m.user_id, v_application.store_id, p_application_id, 'application.' || p_action
  from public.user_memberships as m
  where m.store_id = v_application.store_id and m.role in ('store_admin', 'store_staff') and m.active;
end;
$$;
