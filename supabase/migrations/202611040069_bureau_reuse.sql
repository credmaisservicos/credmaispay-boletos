-- Reuse of consultation results (owner decision): when a CPF/CNPJ was already consulted with the same items
-- within bureau_reuse_days, a new consultation (any store, or an operator pull) gets the saved result instead
-- of a new provider call. The store still pays its price; the provider is not charged again. The screen shows
-- the date of the saved result, and the user can ask for a fresh paid consultation. 0 days turns reuse off.
alter table public.platform_settings add column bureau_reuse_days integer not null default 30 check (bureau_reuse_days between 0 and 365);
grant select (bureau_reuse_days) on public.platform_settings to authenticated;

alter table public.bureau_consultations
  add column reused_from uuid references public.bureau_consultations(id),
  add column cached_at timestamptz,
  -- Provider id of the original consultation, for the PDF of a reused result (provider_id stays unique).
  add column provider_ref text check (provider_ref is null or length(provider_ref) <= 120);

-- Latest finished consultation of the document that answered every requested item without error.
create or replace function private.bureau_reuse_source(p_document text, p_items text[], p_days integer)
returns public.bureau_consultations language sql stable security definer set search_path = '' as $$
  select c.* from public.bureau_consultations c
  where p_days > 0 and c.document = p_document and c.status = 'concluido' and c.results is not null
    and jsonb_typeof(c.results) = 'array' and c.reused_from is null and coalesce(c.cached_at, c.finished_at) is not null
    and c.finished_at > now() - make_interval(days => p_days)
    and c.items @> p_items
    and not exists (
      select 1 from unnest(p_items) as wanted(code)
      where not exists (
        select 1 from jsonb_array_elements(c.results) r
        where r ->> 'item' = wanted.code and (r -> 'erro' is null or jsonb_typeof(r -> 'erro') = 'null' or r ->> 'erro' = '')))
  order by c.finished_at desc limit 1
$$;
revoke all on function private.bureau_reuse_source(text, text[], integer) from public;

-- Marks a just-created consultation as answered from a saved result (requested items only).
create or replace function private.bureau_apply_reuse(p_id uuid, p_source public.bureau_consultations, p_items text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.bureau_consultations set
    status = 'concluido', finished_at = now(), provider_cost_cents = 0, sandbox = p_source.sandbox,
    reused_from = p_source.id, cached_at = p_source.finished_at, provider_ref = p_source.provider_id,
    results = (select coalesce(jsonb_agg(r), '[]'::jsonb) from jsonb_array_elements(p_source.results) r where r ->> 'item' = any(p_items))
  where id = p_id;
end; $$;
revoke all on function private.bureau_apply_reuse(uuid, public.bureau_consultations, text[]) from public;

drop function public.start_store_consultation(text, text[], text, boolean);
create or replace function public.start_store_consultation(p_document text, p_items text[], p_cep text, p_consent boolean, p_fresh boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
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
  if v_store is null or not (select private.store_can('vender')) then raise exception 'store access required' using errcode = '42501'; end if;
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
end; $$;
revoke all on function public.start_store_consultation(text, text[], text, boolean, boolean) from public, anon;
grant execute on function public.start_store_consultation(text, text[], text, boolean, boolean) to authenticated;

drop function public.start_operator_consultation(uuid, text[]);
create or replace function public.start_operator_consultation(p_application_id uuid, p_items text[], p_fresh boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_cpf text;
  v_store uuid;
  v_prices jsonb;
  v_provider bigint;
  v_id uuid := gen_random_uuid();
  v_source public.bureau_consultations;
  v_days integer := (select bureau_reuse_days from public.platform_settings where singleton);
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select c.cpf, a.store_id into v_cpf, v_store from public.applications a join public.customers c on c.id = a.customer_id
  where a.id = p_application_id;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  v_cpf := regexp_replace(coalesce(v_cpf, ''), '\D', '', 'g');
  if not private.valid_cpf(v_cpf) then raise exception 'documento_invalido' using errcode = '22023'; end if;
  v_prices := private.bureau_price_items(p_items, 'cpf', null, 0);
  select sum((value ->> 'provider')::bigint) into v_provider from jsonb_each(v_prices);
  insert into public.bureau_consultations (id, application_id, requested_by, source, document_type, document, items, item_prices, provider_cost_cents)
  values (v_id, p_application_id, (select auth.uid()), 'operator', 'cpf', v_cpf, p_items, v_prices, v_provider);
  if not coalesce(p_fresh, false) then
    v_source := private.bureau_reuse_source(v_cpf, p_items, coalesce(v_days, 0));
    if v_source.id is not null then perform private.bureau_apply_reuse(v_id, v_source, p_items); end if;
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, p_application_id, (select auth.uid()), 'bureau.consulted', jsonb_build_object('consultation_id', v_id, 'items', p_items,
    'provider_cost_cents', case when v_source.id is null then v_provider else 0 end, 'reused_from', v_source.id));
  return v_id;
end; $$;
revoke all on function public.start_operator_consultation(uuid, text[], boolean) from public, anon;
grant execute on function public.start_operator_consultation(uuid, text[], boolean) to authenticated;

-- Admin sets how many days a saved result can be reused (0 = always a fresh consultation).
create or replace function public.set_bureau_reuse_days(p_days integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_days is null or p_days not between 0 and 365 then raise exception 'invalid days' using errcode = '22023'; end if;
  update public.platform_settings set bureau_reuse_days = p_days where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'bureau_reuse_days', 'days', p_days));
end; $$;
revoke all on function public.set_bureau_reuse_days(integer) from public, anon;
grant execute on function public.set_bureau_reuse_days(integer) to authenticated;
