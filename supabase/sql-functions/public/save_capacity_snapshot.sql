CREATE OR REPLACE FUNCTION public.save_capacity_snapshot(p_application_id uuid, p_policy text, p_status text, p_document_ids uuid[], p_income bigint, p_expenses bigint, p_surplus bigint, p_cap bigint, p_result jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid;
  v_last public.application_capacity_snapshots;
  v_version integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select store_id into v_store from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  select * into v_last from public.application_capacity_snapshots where application_id = p_application_id order by version desc limit 1;
  if found and v_last.policy_version = p_policy and v_last.status = p_status and v_last.document_ids = p_document_ids
    and v_last.income_cents is not distinct from p_income and v_last.expenses_cents = p_expenses
    and v_last.surplus_cents is not distinct from p_surplus and v_last.cap_cents is not distinct from p_cap
    and v_last.result is not distinct from p_result then
    return v_last.version;
  end if;
  v_version := coalesce(v_last.version, 0) + 1;
  insert into public.application_capacity_snapshots (application_id, store_id, version, policy_version, status, document_ids, income_cents, expenses_cents, surplus_cents, cap_cents, result)
  values (p_application_id, v_store, v_version, p_policy, p_status, p_document_ids, p_income, p_expenses, p_surplus, p_cap, p_result);
  return v_version;
end; $$;
