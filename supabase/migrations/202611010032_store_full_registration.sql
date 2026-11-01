-- Complete store registration: legal person (CNPJ) or individual (CPF), segment, responsible person,
-- contacts and address. Registered and edited by admins; check digits validated here too.

alter table public.stores
  add column person_type text not null default 'pj' check (person_type in ('pj', 'pf')),
  add column owner_cpf text check (owner_cpf is null or owner_cpf ~ '^[0-9]{11}$'),
  add column segment text check (segment is null or segment in ('otica', 'moveis', 'eletro', 'celulares', 'informatica', 'roupas', 'calcados', 'joias', 'materiais_construcao', 'motos_bicicletas', 'auto_pecas', 'saude', 'beleza', 'educacao', 'servicos', 'outro')),
  add column segment_other text check (segment_other is null or length(segment_other) <= 80),
  add column state_registration text check (state_registration is null or length(state_registration) <= 30),
  add column opening_date date,
  add column monthly_revenue_cents bigint check (monthly_revenue_cents is null or monthly_revenue_cents between 0 and 100000000000),
  add column responsible_name text check (responsible_name is null or length(responsible_name) between 3 and 120),
  add column responsible_cpf text check (responsible_cpf is null or responsible_cpf ~ '^[0-9]{11}$'),
  add column responsible_phone text check (responsible_phone is null or responsible_phone ~ '^[0-9]{10,11}$'),
  add column responsible_email text check (responsible_email is null or length(responsible_email) <= 254),
  add column whatsapp text check (whatsapp is null or whatsapp ~ '^[0-9]{10,11}$'),
  add column website text check (website is null or length(website) <= 160);

grant select (person_type, owner_cpf, segment, segment_other, state_registration, opening_date, monthly_revenue_cents,
  responsible_name, responsible_cpf, responsible_phone, responsible_email, whatsapp, website) on public.stores to authenticated;

create function private.valid_cpf(p text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare v text := regexp_replace(coalesce(p, ''), '\D', '', 'g'); s integer; d1 integer; d2 integer;
begin
  if v !~ '^\d{11}$' or v ~ '^(\d)\1{10}$' then return false; end if;
  s := 0; for i in 1..9 loop s := s + substr(v, i, 1)::integer * (11 - i); end loop;
  d1 := (s * 10) % 11; if d1 = 10 then d1 := 0; end if;
  s := 0; for i in 1..10 loop s := s + substr(v, i, 1)::integer * (12 - i); end loop;
  d2 := (s * 10) % 11; if d2 = 10 then d2 := 0; end if;
  return d1 = substr(v, 10, 1)::integer and d2 = substr(v, 11, 1)::integer;
end; $$;

create function private.valid_cnpj(p text)
returns boolean language plpgsql immutable set search_path = '' as $$
declare v text := regexp_replace(coalesce(p, ''), '\D', '', 'g'); w1 integer[] := '{5,4,3,2,9,8,7,6,5,4,3,2}'; w2 integer[] := '{6,5,4,3,2,9,8,7,6,5,4,3,2}'; s integer; d1 integer; d2 integer;
begin
  if v !~ '^\d{14}$' or v ~ '^(\d)\1{13}$' then return false; end if;
  s := 0; for i in 1..12 loop s := s + substr(v, i, 1)::integer * w1[i]; end loop;
  d1 := case when s % 11 < 2 then 0 else 11 - s % 11 end;
  s := 0; for i in 1..13 loop s := s + substr(v, i, 1)::integer * w2[i]; end loop;
  d2 := case when s % 11 < 2 then 0 else 11 - s % 11 end;
  return d1 = substr(v, 13, 1)::integer and d2 = substr(v, 14, 1)::integer;
end; $$;
revoke all on function private.valid_cpf(text), private.valid_cnpj(text) from public;

-- Writes every registration field from a JSON object (validated) into the store row.
create function private.apply_store_registration(p_store_id uuid, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_type text := coalesce(p ->> 'person_type', 'pj');
  v_cnpj text := nullif(regexp_replace(coalesce(p ->> 'cnpj', ''), '\D', '', 'g'), '');
  v_owner text := nullif(regexp_replace(coalesce(p ->> 'owner_cpf', ''), '\D', '', 'g'), '');
  v_resp_cpf text := nullif(regexp_replace(coalesce(p ->> 'responsible_cpf', ''), '\D', '', 'g'), '');
  v_text text;
begin
  if v_type not in ('pj', 'pf') then raise exception 'invalid person type' using errcode = '22023'; end if;
  if v_type = 'pj' and (v_cnpj is null or not private.valid_cnpj(v_cnpj)) then raise exception 'invalid cnpj' using errcode = '22023'; end if;
  if v_type = 'pf' and (v_owner is null or not private.valid_cpf(v_owner)) then raise exception 'invalid cpf' using errcode = '22023'; end if;
  if v_resp_cpf is not null and not private.valid_cpf(v_resp_cpf) then raise exception 'invalid responsible cpf' using errcode = '22023'; end if;
  if v_type = 'pj' and exists (select 1 from public.stores where cnpj = v_cnpj and id <> p_store_id) then raise exception 'cnpj already registered' using errcode = '23505'; end if;
  if v_type = 'pf' and exists (select 1 from public.stores where owner_cpf = v_owner and person_type = 'pf' and id <> p_store_id) then raise exception 'cpf already registered' using errcode = '23505'; end if;
  foreach v_text in array array['legal_name', 'segment', 'responsible_name', 'responsible_phone', 'phone', 'email', 'postal_code', 'address_line', 'address_number', 'neighborhood', 'city', 'state'] loop
    if nullif(trim(coalesce(p ->> v_text, '')), '') is null then raise exception 'missing %', v_text using errcode = '22023'; end if;
  end loop;
  update public.stores set
    name = trim(coalesce(nullif(trim(p ->> 'name'), ''), name)),
    person_type = v_type,
    cnpj = case when v_type = 'pj' then v_cnpj end,
    owner_cpf = case when v_type = 'pf' then v_owner end,
    legal_name = left(trim(p ->> 'legal_name'), 180),
    segment = p ->> 'segment',
    segment_other = case when p ->> 'segment' = 'outro' then nullif(left(trim(coalesce(p ->> 'segment_other', '')), 80), '') end,
    state_registration = nullif(left(trim(coalesce(p ->> 'state_registration', '')), 30), ''),
    opening_date = nullif(p ->> 'opening_date', '')::date,
    monthly_revenue_cents = nullif(p ->> 'monthly_revenue_cents', '')::bigint,
    responsible_name = trim(p ->> 'responsible_name'),
    responsible_cpf = coalesce(v_resp_cpf, case when v_type = 'pf' then v_owner end),
    responsible_phone = regexp_replace(p ->> 'responsible_phone', '\D', '', 'g'),
    responsible_email = nullif(lower(trim(coalesce(p ->> 'responsible_email', ''))), ''),
    phone = left(trim(p ->> 'phone'), 30),
    whatsapp = nullif(regexp_replace(coalesce(p ->> 'whatsapp', ''), '\D', '', 'g'), ''),
    email = lower(trim(p ->> 'email')),
    website = nullif(left(trim(coalesce(p ->> 'website', '')), 160), ''),
    postal_code = regexp_replace(p ->> 'postal_code', '\D', '', 'g'),
    address_line = left(trim(p ->> 'address_line'), 180),
    address_number = left(trim(p ->> 'address_number'), 30),
    address_complement = nullif(left(trim(coalesce(p ->> 'address_complement', '')), 100), ''),
    neighborhood = left(trim(p ->> 'neighborhood'), 100),
    city = left(trim(p ->> 'city'), 100),
    state = upper(trim(p ->> 'state'))
  where id = p_store_id;
end; $$;
revoke all on function private.apply_store_registration(uuid, jsonb) from public;

-- Admin registers a store with the complete data in one step.
create function public.register_store(p_data jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_slug text := lower(trim(coalesce(p_data ->> 'slug', '')));
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120 then raise exception 'invalid name' using errcode = '22023'; end if;
  if v_slug !~ '^[a-z0-9-]{2,120}$' then raise exception 'invalid slug' using errcode = '22023'; end if;
  insert into public.stores (name, slug) values (trim(p_data ->> 'name'), v_slug) returning id into v_id;
  perform private.apply_store_registration(v_id, p_data);
  insert into public.audit_events (store_id, actor_id, event_type, details) values (v_id, (select auth.uid()), 'store.created', jsonb_build_object('complete', true));
  return v_id;
end; $$;

-- Admin edits the registration later (complete set of fields again).
create function public.update_store_registration(p_store_id uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'store not found' using errcode = '22023'; end if;
  if length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120 then raise exception 'invalid name' using errcode = '22023'; end if;
  perform private.apply_store_registration(p_store_id, p_data);
  insert into public.audit_events (store_id, actor_id, event_type) values (p_store_id, (select auth.uid()), 'store.registration_updated');
end; $$;

revoke all on function public.register_store(jsonb), public.update_store_registration(uuid, jsonb) from public, anon;
grant execute on function public.register_store(jsonb), public.update_store_registration(uuid, jsonb) to authenticated;
