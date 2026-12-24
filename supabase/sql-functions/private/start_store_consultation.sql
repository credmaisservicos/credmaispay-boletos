CREATE OR REPLACE FUNCTION private.start_store_consultation(p_document text, p_items text[], p_cep text, p_consent boolean, p_fresh boolean DEFAULT false) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_store uuid := (select private.current_store_id());
  v_settings public.platform_settings;
  v_doc text := upper(regexp_replace(coalesce(p_document, ''), '[^0-9A-Za-z]', '', 'g'));
  v_type text;
  v_cep text := nullif(regexp_replace(coalesce(p_cep, ''), '\D', '', 'g'), '');
  v_prices jsonb;
  v_total bigint;
  v_provider bigint;
  v_id uuid := gen_random_uuid();
  v_source public.bureau_consultations;
begin
  if v_store is null or not (select private.store_can('consultas_fazer')) then raise exception 'store access required' using errcode = '42501'; end if;
  select * into v_settings from public.platform_settings where singleton;
  if not v_settings.bureau_store_enabled then raise exception 'consulta_desligada' using errcode = '22023'; end if;
  if p_consent is not true then raise exception 'consentimento_obrigatorio' using errcode = '22023'; end if;
  if v_doc ~ '^[0-9]{11}$' and private.valid_cpf(v_doc) then v_type := 'cpf';
  elsif v_doc ~ '^[0-9A-Z]{12}[0-9]{2}$' and private.valid_cnpj(v_doc) then v_type := 'cnpj';
  else raise exception 'documento_invalido' using errcode = '22023'; end if;
  if v_cep is not null and v_cep !~ '^[0-9]{8}$' then raise exception 'cep_invalido' using errcode = '22023'; end if;

  v_prices := private.bureau_price_items(p_items, v_type, v_cep, v_settings.bureau_markup_bps);
  select sum((value ->> 'store')::bigint), sum((value ->> 'provider')::bigint) into v_total, v_provider from jsonb_each(v_prices);

  insert into public.bureau_consultations (id, store_id, requested_by, source, document_type, document, cep, items, item_prices,
    provider_cost_cents, charged_cents, consent_at)
  values (v_id, v_store, (select auth.uid()), 'store', v_type, v_doc, v_cep, p_items, v_prices, v_provider, v_total, now());
  if v_total > 0 then
    perform private.store_credit_move(v_store, 'consulta', -v_total, v_id, null, null, (select auth.uid()));
  end if;
  if not coalesce(p_fresh, false) and v_cep is null then
    v_source := private.bureau_reuse_source(v_doc, p_items, v_settings.bureau_reuse_days);
    if v_source.id is not null then perform private.bureau_apply_reuse(v_id, v_source, p_items); end if;
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'bureau.consulted', jsonb_build_object('consultation_id', v_id, 'document_type', v_type,
    'items', p_items, 'charged_cents', v_total, 'consent', true, 'reused_from', v_source.id));
  return v_id;
end; $_$;
