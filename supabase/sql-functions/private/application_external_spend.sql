CREATE OR REPLACE FUNCTION private.application_external_spend(p_application_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with bureau as (
    select c.status, c.error_code, c.provider_cost_cents,
      coalesce((select sum((e.value ->> 'provider')::bigint) from jsonb_each(c.item_prices) e), 0) as priced
    from public.bureau_consultations c where c.application_id = p_application_id and c.reused_from is null
  ), clean_errors as (
    -- Failures that prove the provider refused the request before billing; any other failure may have been billed.
    select b.* from bureau b where b.status = 'erro' and (b.error_code in ('saldo_insuficiente', 'limite_taxa', 'limite_concorrencia', 'not_configured', 'erro_provedor')
      or b.error_code in ('http_400', 'http_401', 'http_402', 'http_403', 'http_422'))
  )
  select jsonb_build_object(
    'reserved_cents', coalesce((select sum(priced) from bureau where status = 'processando'), 0)
      + coalesce((select sum(cost_cents) from public.application_identity_checks where application_id = p_application_id and cost_state = 'reserved'), 0),
    'confirmed_cents', coalesce((select sum(provider_cost_cents) from bureau where status = 'concluido'), 0)
      + coalesce((select sum(cost_cents) from public.application_identity_checks where application_id = p_application_id and cost_state = 'confirmed'), 0),
    'uncertain_cents', coalesce((select sum(priced) from bureau where status = 'erro') - (select coalesce(sum(priced), 0) from clean_errors), 0)
      + coalesce((select sum(cost_cents) from public.application_identity_checks where application_id = p_application_id and cost_state = 'uncertain'), 0),
    'limit_cents', private.external_spend_limit_cents()
  )
$$;
