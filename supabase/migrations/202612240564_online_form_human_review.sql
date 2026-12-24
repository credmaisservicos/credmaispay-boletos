-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

-- function: private.auto_approve_personal_application
CREATE OR REPLACE FUNCTION private.auto_approve_personal_application(p_application_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
    -- Only automatically converted intakes have estimated terms. A proposal completed
    -- and priced by the store follows the ordinary store flow (origin = 'store').
    when v_app.origin = 'online_form' then 'termos_estimados'
    when not coalesce(v_documents_complete, false) then 'documentos'
    when (select r.recommendation from public.application_ai_reviews r where r.application_id = p_application_id) is distinct from 'approve' then 'parecer'
    when v_app.proposed_sale_amount_cents - v_app.proposed_entry_cents > v_settings.auto_approve_max_cents then 'valor'
    -- The installment must fit the payment capacity read from the bank statements: 30% of what is left after every
    -- expense, counting the most installments one calendar month can hold (weekly 5, fortnightly 3, monthly 1).
    when not exists (select 1 from (select s.status,s.cap_cents from public.application_capacity_snapshots s
        where s.application_id=p_application_id order by s.version desc limit 1) c
      where c.status='ready' and c.cap_cents is not null
        and v_app.proposed_installment_cents * case v_app.proposed_payment_frequency when 'weekly' then 5 when 'fortnightly' then 3 else 1 end
          <= c.cap_cents) then 'capacidade'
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
-- end function: private.auto_approve_personal_application
