-- Validate optional postal codes only on creation, after either submission RPC has handled token recovery.
create or replace function private.insert_pre_application(p_slug text, p_data jsonb, p_token_hash text, p_agent uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store public.stores;
  v_cpf text := regexp_replace(coalesce(p_data ->> 'cpf', ''), '\D', '', 'g');
  v_postal_code text := nullif(regexp_replace(coalesce(p_data ->> 'postal_code', ''), '\D', '', 'g'), '');
  v_session uuid;
  v_id uuid;
begin
  select * into v_store from public.stores where slug = lower(p_slug) and active;
  if not found then return jsonb_build_object('error', 'store_not_found'); end if;
  if nullif(p_data -> 'buyer_company', 'null'::jsonb) is not null and v_store.segment is distinct from 'pneus' then
    return jsonb_build_object('error', 'invalid_buyer_company');
  end if;
  if not private.valid_cpf(v_cpf) then return jsonb_build_object('error', 'invalid_cpf'); end if;
  if v_postal_code is not null and v_postal_code !~ '^[0-9]{8}$' then
    return jsonb_build_object('error', 'invalid_postal_code');
  end if;
  if (select count(*) from public.pre_applications where cpf = v_cpf and store_id = v_store.id and created_at > now() - interval '1 day') >= 3
    or (select count(*) from public.pre_applications where store_id = v_store.id and created_at > now() - interval '1 hour') >= 40
    or (p_agent is not null and (select count(*) from public.pre_applications where field_agent_id = p_agent and created_at > now() - interval '1 hour') >= 30) then
    return jsonb_build_object('error', 'too_many');
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid token' using errcode = '22023'; end if;
  insert into public.upload_sessions (store_id, token_hash, created_by, expires_at)
  values (v_store.id, p_token_hash, p_agent, now() + interval '3 days') returning id into v_session;
  insert into public.pre_applications (store_id, upload_session_id, full_name, cpf, birth_date, phone, email, postal_code, address_line,
    address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents, product, amount_cents, consent_at,
    field_agent_id, source, buyer_company)
  values (v_store.id, v_session, left(trim(p_data ->> 'full_name'), 180), v_cpf, nullif(p_data ->> 'birth_date', '')::date,
    left(regexp_replace(coalesce(p_data ->> 'phone', ''), '\D', '', 'g'), 20), nullif(left(trim(p_data ->> 'email'), 254), ''),
    v_postal_code, nullif(left(trim(p_data ->> 'address_line'), 180), ''),
    nullif(left(trim(p_data ->> 'address_number'), 30), ''), nullif(left(trim(p_data ->> 'address_complement'), 100), ''),
    nullif(left(trim(p_data ->> 'neighborhood'), 100), ''), nullif(left(trim(p_data ->> 'city'), 100), ''), nullif(upper(trim(p_data ->> 'state')), ''),
    nullif(left(trim(p_data ->> 'occupation'), 120), ''), nullif(p_data ->> 'monthly_income_cents', '')::bigint,
    nullif(left(trim(p_data ->> 'product'), 200), ''), nullif(p_data ->> 'amount_cents', '')::bigint, now(),
    p_agent, case when p_agent is null then null else 'equipe_rua' end, nullif(p_data -> 'buyer_company', 'null'::jsonb))
  returning id into v_id;
  perform private.notify_store(v_store.id, 'pre_application.received', '/loja/fichas', null,
    jsonb_build_object('name', split_part(trim(p_data ->> 'full_name'), ' ', 1)));
  return jsonb_build_object('id', v_id, 'store_name', v_store.name);
end; $$;
