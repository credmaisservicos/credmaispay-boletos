-- Serialize approvals by normalized company identity to prevent concurrent duplicate registrations.
create or replace function private.apply_store_registration(p_store_id uuid, p jsonb, p_owner uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_type text := coalesce(p ->> 'person_type', 'pj');
  v_cnpj text := nullif(upper(regexp_replace(coalesce(p ->> 'cnpj', ''), '[^0-9A-Za-z]', '', 'g')), '');
  v_owner text := nullif(regexp_replace(coalesce(p ->> 'owner_cpf', ''), '\D', '', 'g'), '');
  v_resp_cpf text := nullif(regexp_replace(coalesce(p ->> 'responsible_cpf', ''), '\D', '', 'g'), '');
  v_text text;
begin
  if v_type not in ('pj', 'pf') then raise exception 'invalid person type' using errcode = '22023'; end if;
  if v_type = 'pj' and (v_cnpj is null or not private.valid_cnpj(v_cnpj)) then raise exception 'invalid cnpj' using errcode = '22023'; end if;
  if v_type = 'pf' and (v_owner is null or not private.valid_cpf(v_owner)) then raise exception 'invalid cpf' using errcode = '22023'; end if;
  if v_resp_cpf is not null and not private.valid_cpf(v_resp_cpf) then raise exception 'invalid responsible cpf' using errcode = '22023'; end if;

  -- All approvals for the same normalized CNPJ/CPF take this lock before checking existing stores.
  perform pg_advisory_xact_lock(hashtextextended(v_type || ':' || case when v_type = 'pj' then v_cnpj else v_owner end, 0));
  if v_type = 'pj' and exists (select 1 from public.stores s where s.cnpj = v_cnpj and s.id <> p_store_id
      and not private.same_owner(p_store_id, s.id, p_owner)) then raise exception 'cnpj already registered' using errcode = '23505'; end if;
  if v_type = 'pf' and exists (select 1 from public.stores s where s.owner_cpf = v_owner and s.person_type = 'pf' and s.id <> p_store_id
      and not private.same_owner(p_store_id, s.id, p_owner)) then raise exception 'cpf already registered' using errcode = '23505'; end if;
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
revoke all on function private.apply_store_registration(uuid, jsonb, uuid) from public;
