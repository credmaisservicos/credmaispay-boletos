CREATE OR REPLACE FUNCTION public.start_operator_consultation(p_application_id uuid, p_items text[], p_fresh boolean DEFAULT false) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cpf text;
  v_store uuid;
  v_prices jsonb;
  v_provider bigint;
  v_id uuid := gen_random_uuid();
  v_dup uuid;
  v_spend jsonb;
  v_source public.bureau_consultations;
  v_days integer := (select bureau_reuse_days from public.platform_settings where singleton);
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select c.cpf, a.store_id into v_cpf, v_store from public.applications a join public.customers c on c.id = a.customer_id
  where a.id = p_application_id;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  perform 1 from public.applications where id = p_application_id for update;
  v_cpf := regexp_replace(coalesce(v_cpf, ''), '\D', '', 'g');
  if not private.valid_cpf(v_cpf) then raise exception 'documento_invalido' using errcode = '22023'; end if;
  select c.id into v_dup from public.bureau_consultations c
  where c.application_id = p_application_id and c.source = 'operator' and c.status = 'processando' and c.created_at > now() - interval '2 minutes'
    and (select array_agg(x order by x) from unnest(c.items) x) = (select array_agg(x order by x) from unnest(p_items) x)
  limit 1;
  if v_dup is not null then return v_dup; end if;
  v_prices := private.bureau_price_items(p_items, 'cpf', null, 0);
  select sum((value ->> 'provider')::bigint) into v_provider from jsonb_each(v_prices);
  insert into public.bureau_consultations (id, application_id, requested_by, source, document_type, document, items, item_prices, provider_cost_cents)
  values (v_id, p_application_id, (select auth.uid()), 'operator', 'cpf', v_cpf, p_items, v_prices, v_provider);
  if not coalesce(p_fresh, false) then
    v_source := private.bureau_reuse_source(v_cpf, p_items, coalesce(v_days, 0));
    if v_source.id is not null then perform private.bureau_apply_reuse(v_id, v_source, p_items); end if;
  end if;
  v_spend := private.application_external_spend(p_application_id);
  if (v_spend ->> 'reserved_cents')::bigint + (v_spend ->> 'confirmed_cents')::bigint + (v_spend ->> 'uncertain_cents')::bigint > private.external_spend_limit_cents() then
    raise exception 'orcamento_excedido' using errcode = '22023';
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, p_application_id, (select auth.uid()), 'bureau.consulted', jsonb_build_object('consultation_id', v_id, 'items', p_items,
    'provider_cost_cents', case when v_source.id is null then v_provider else 0 end, 'reused_from', v_source.id));
  return v_id;
end; $$;

CREATE OR REPLACE FUNCTION public.start_operator_consultation(p_request_nonce uuid, p_application_id uuid, p_items text[], p_fresh boolean DEFAULT false) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_id uuid; v_existing uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  v_existing := private.claim_bureau_consultation_request(p_request_nonce, 'application', jsonb_build_object(
    'application_id', p_application_id, 'items', p_items, 'fresh', p_fresh
  ));
  if v_existing is not null then return v_existing; end if;
  v_id := public.start_operator_consultation(p_application_id, p_items, p_fresh);
  perform private.finish_bureau_consultation_request(p_request_nonce, v_id);
  return v_id;
end; $$;
