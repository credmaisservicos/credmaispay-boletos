alter table public.stores add column credit_portfolio_limit_cents bigint
  check (credit_portfolio_limit_cents between 0 and 999999999999);

create function private.open_financed_principal(p_cpf text,p_store_id uuid,p_exclude_application uuid)
returns bigint language sql stable set search_path='' as $$
  with eligible_cases as (
    select a.id,a.status
    from public.customers c join public.applications a on a.customer_id=c.id
    where p_store_id is null and c.cpf=p_cpf and a.buyer_company is null and a.id is distinct from p_exclude_application
    union all
    select a.id,a.status from public.applications a
    where a.store_id=p_store_id and a.id is distinct from p_exclude_application
  ), open_sales as (
    select least(s.sale_amount_cents-s.entry_cents,
      round((s.sale_amount_cents-s.entry_cents)::numeric
        * (coalesce(i.balance,0)+coalesce(g.balance,0))/s.total_installments_cents))::bigint as amount
    from eligible_cases a join public.sales s on s.application_id=a.id
    left join lateral (
      select sum(greatest(i.amount_cents-coalesce(i.paid_amount_cents,0),0)) as balance
      from public.installments i where i.sale_id=s.id
        and i.status not in ('paid','cancelled') and i.written_off_at is null
    ) i on true
    left join lateral (
      select sum(g.original_cents::numeric
        * greatest(gi.amount_cents-coalesce(gi.paid_amount_cents,0),0)/g.total_cents) as balance
      from public.agreements g join public.agreement_installments gi on gi.agreement_id=g.id and gi.status='open'
      where g.sale_id=s.id and g.status='active'
    ) g on true
    where s.status='active' and s.total_installments_cents>0
  ), reservations as (
    select d.approved_sale_amount_cents-d.approved_entry_cents as amount
    from eligible_cases a
    join lateral (
      select x.approved_sale_amount_cents,x.approved_entry_cents,x.valid_until
      from public.application_decisions x where x.application_id=a.id and x.action='approved'
      order by x.created_at desc,x.id desc limit 1
    ) d on d.valid_until>=(now() at time zone 'America/Sao_Paulo')::date
    where a.status='approved' and not exists(select from public.sales s where s.application_id=a.id)
  )
  select coalesce(sum(amount),0)::bigint from (select amount from open_sales union all select amount from reservations) balance;
$$;
revoke all on function private.open_financed_principal(text,uuid,uuid) from public,anon,authenticated,service_role;

create or replace function private.open_principal_for_cpf(p_cpf text,p_exclude_application uuid)
returns bigint language sql stable set search_path='' as $$
  select private.open_financed_principal(p_cpf,null,p_exclude_application);
$$;

create function public.store_credit_portfolios(p_store_ids uuid[])
returns table(store_id uuid,limit_cents bigint,open_cents bigint)
language sql stable security definer set search_path='' as $$
  select s.id,s.credit_portfolio_limit_cents,private.open_financed_principal(null,s.id,null)
  from public.stores s
  where (select private.operator_can('credit')) and cardinality(p_store_ids) between 1 and 50
    and s.id=any(p_store_ids) and s.credit_portfolio_limit_cents is not null;
$$;
revoke all on function public.store_credit_portfolios(uuid[]) from public,anon;
grant execute on function public.store_credit_portfolios(uuid[]) to authenticated;

create function public.set_store_credit_portfolio(p_store_id uuid,p_limit_cents bigint)
returns void language plpgsql security definer set search_path='' as $$
declare v_previous bigint;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_limit_cents<0 or p_limit_cents>999999999999 then raise exception 'invalid portfolio ceiling' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('store-credit:'||p_store_id,0));
  select credit_portfolio_limit_cents into v_previous from public.stores where id=p_store_id for update;
  if not found then raise exception 'store not found' using errcode='P0002'; end if;
  if v_previous is not distinct from p_limit_cents then return; end if;
  update public.stores set credit_portfolio_limit_cents=p_limit_cents where id=p_store_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store_id,(select auth.uid()),'store.credit_portfolio_changed',
    jsonb_build_object('previous_cents',v_previous,'limit_cents',p_limit_cents));
end;
$$;
revoke all on function public.set_store_credit_portfolio(uuid,bigint) from public,anon;
grant execute on function public.set_store_credit_portfolio(uuid,bigint) to authenticated;

create or replace function private.apply_decision(
  p_application_id uuid, p_action text, p_reason text, p_approved_sale_amount_cents bigint, p_approved_entry_cents bigint,
  p_approved_installment_count integer, p_approved_addon_rate_bps integer, p_valid_until date, p_actor uuid, p_automatic boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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

create or replace function private.auto_approve_personal_application(p_application_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.platform_settings;
  v_app public.applications;
  v_input jsonb;
  v_history jsonb;
  v_documents_complete boolean;
  v_rate integer;
  v_result text;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  select * into v_settings from public.platform_settings where singleton;
  select * into v_app from public.applications where id = p_application_id for update;
  v_input := public.ai_review_input(p_application_id);
  v_history := v_input -> 'history';

  select r.documents_read_complete and r.documents_ok
    and (select count(*) from public.application_documents d where d.application_id = p_application_id and d.active and d.document_type = 'identity') = 1
    and (select count(*) from public.application_documents d where d.application_id = p_application_id and d.active and d.document_type = 'address') = 1
    and (select count(*) from public.application_documents d where d.application_id = p_application_id and d.active and d.document_type = 'bank_statement') = 3
    and (select count(distinct d.statement_month) from public.application_documents d where d.application_id = p_application_id and d.active and d.document_type = 'bank_statement') = 3
    and (select count(*) from public.application_documents d where d.application_id = p_application_id and d.active and d.document_type in ('payslip', 'other_income')) >= 1
  into v_documents_complete
  from public.application_ai_reviews r
  where r.application_id = p_application_id;

  v_result := case
    when not coalesce(v_settings.auto_approve_enabled, false) then 'desligada'
    when v_app.id is null or v_app.status <> 'submitted' then 'status'
    when not coalesce(v_documents_complete, false) then 'documentos'
    when (select r.recommendation from public.application_ai_reviews r where r.application_id = p_application_id) is distinct from 'approve' then 'parecer'
    when v_app.proposed_sale_amount_cents - v_app.proposed_entry_cents > v_settings.auto_approve_max_cents then 'valor'
    when jsonb_array_length(coalesce(v_input -> 'signals', '[]'::jsonb)) > 0 then 'sinais'
    when jsonb_array_length(coalesce(v_input -> 'document_issues', '[]'::jsonb)) > 0 then 'documentos'
    when coalesce((v_history ->> 'paid_installments')::int, 0) < v_settings.auto_approve_min_paid then 'historico'
    when coalesce((v_history ->> 'paid_late_installments')::int, 0) + coalesce((v_history ->> 'overdue_installments')::int, 0)
      + coalesce((v_history ->> 'written_off_installments')::int, 0) + coalesce((v_history ->> 'agreement_installments')::int, 0) > 0 then 'atrasos'
    else 'approved'
  end;
  if v_result = 'approved' then
    v_rate := case v_app.proposed_payment_frequency
      when 'weekly' then v_settings.default_weekly_rate_bps
      when 'fortnightly' then v_settings.default_fortnightly_rate_bps
      else v_settings.default_addon_rate_bps end;
    begin
      perform private.apply_decision(p_application_id, 'approved',
        'Aprovada automaticamente: cliente com historico de pagamento em dia e valor dentro do limite.',
        v_app.proposed_sale_amount_cents, v_app.proposed_entry_cents, v_app.proposed_installment_count, v_rate,
        (now() at time zone 'America/Sao_Paulo')::date + coalesce(v_settings.approval_valid_days, 7), null, true);
    exception when sqlstate 'P0L01' then
      v_result:='limite_cpf';
      when sqlstate 'P0L02' then v_result:='limite_loja';
    end;
  end if;
  update public.application_ai_reviews set auto_result = v_result where application_id = p_application_id;
  return v_result;
end;
$$;

-- Previously defined RPCs may still be owned by postgres when this release runs as supabase_admin.
grant execute on function private.recent_mfa(integer),
  private.store_account_requires_mfa(),
  private.customer_session_recent_for_contract(text),
  private.open_principal_for_cpf(text,uuid),
  private.open_financed_principal(text,uuid,uuid)
to postgres;
notify pgrst,'reload schema';
