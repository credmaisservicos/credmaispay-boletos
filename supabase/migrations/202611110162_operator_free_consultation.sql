-- The owner (operator, credit permission) can consult any CPF or CNPJ from the panel, not only the customer of an
-- application. LGPD: the consultation records the stated purpose and the confirmation of a legitimate basis, and is
-- paid by CredMaisPay (no store is charged). Results stay out of the AI, as for every consultation.

alter table public.bureau_consultations add column purpose text check (purpose is null or length(purpose) between 3 and 200);

alter table public.bureau_consultations drop constraint bureau_consultations_source_shape;
alter table public.bureau_consultations add constraint bureau_consultations_source_shape check (
  (source = 'store' and store_id is not null and application_id is null and consent_at is not null)
  or (source = 'operator' and store_id is null and charged_cents = 0
      and (application_id is not null or (consent_at is not null and purpose is not null)))
);

create function public.start_operator_free_consultation(p_document text, p_items text[], p_cep text, p_purpose text, p_consent boolean, p_fresh boolean default false)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_doc text := upper(regexp_replace(coalesce(p_document, ''), '[^0-9A-Za-z]', '', 'g'));
  v_type text;
  v_cep text := nullif(regexp_replace(coalesce(p_cep, ''), '\D', '', 'g'), '');
  v_purpose text := nullif(left(trim(coalesce(p_purpose, '')), 200), '');
  v_prices jsonb;
  v_provider bigint;
  v_id uuid := gen_random_uuid();
  v_source public.bureau_consultations;
  v_days integer := (select bureau_reuse_days from public.platform_settings where singleton);
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_consent is not true then raise exception 'consentimento_obrigatorio' using errcode = '22023'; end if;
  if v_purpose is null or length(v_purpose) < 3 then raise exception 'finalidade_obrigatoria' using errcode = '22023'; end if;
  if v_doc ~ '^[0-9]{11}$' and private.valid_cpf(v_doc) then v_type := 'cpf';
  elsif v_doc ~ '^[0-9A-Z]{12}[0-9]{2}$' and private.valid_cnpj(v_doc) then v_type := 'cnpj';
  else raise exception 'documento_invalido' using errcode = '22023'; end if;
  if v_cep is not null and v_cep !~ '^[0-9]{8}$' then raise exception 'cep_invalido' using errcode = '22023'; end if;
  v_prices := private.bureau_price_items(p_items, v_type, v_cep, 0);
  select sum((value ->> 'provider')::bigint) into v_provider from jsonb_each(v_prices);
  insert into public.bureau_consultations (id, requested_by, source, document_type, document, cep, items, item_prices, provider_cost_cents, consent_at, purpose)
  values (v_id, (select auth.uid()), 'operator', v_type, v_doc, v_cep, p_items, v_prices, v_provider, now(), v_purpose);
  if not coalesce(p_fresh, false) and v_cep is null then
    v_source := private.bureau_reuse_source(v_doc, p_items, coalesce(v_days, 0));
    if v_source.id is not null then perform private.bureau_apply_reuse(v_id, v_source, p_items); end if;
  end if;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'bureau.consulted', jsonb_build_object('consultation_id', v_id, 'document_type', v_type, 'items', p_items,
    'purpose', v_purpose, 'consent', true, 'provider_cost_cents', case when v_source.id is null then v_provider else 0 end, 'reused_from', v_source.id));
  return v_id;
end; $$;
revoke all on function public.start_operator_free_consultation(text, text[], text, text, boolean, boolean) from public, anon;
grant execute on function public.start_operator_free_consultation(text, text[], text, text, boolean, boolean) to authenticated;
