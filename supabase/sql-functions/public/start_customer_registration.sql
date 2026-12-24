CREATE OR REPLACE FUNCTION public.start_customer_registration(p_id uuid, p_slug text, p_email text, p_full_name text, p_phone text, p_cnpj text, p_code_hash text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_store uuid; v_registration uuid;
begin
  if p_email is null or length(p_email) > 254 or p_email !~ '^[^[:space:],;@<>]+@[^[:space:],;@<>]+\.[^[:space:],;@<>]+$'
    or p_email <> lower(trim(p_email)) or p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  if p_full_name is not null and (p_slug is null or length(trim(p_full_name)) not between 2 and 180
    or p_phone is null or p_phone !~ '^[0-9]{10,11}$' or (p_cnpj is not null and p_cnpj !~ '^[0-9A-Z]{12}[0-9]{2}$')) then return 'invalid'; end if;

  delete from private.customer_registration_challenges c where c.id in (
    select expired.id from private.customer_registration_challenges expired
    where expired.expires_at < now() - interval '1 hour'
    order by expired.expires_at limit 100 for update skip locked
  );
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('customer-registration:' || p_email, 0));
  if (select count(*) from private.customer_registration_challenges c where c.email = p_email and c.created_at > now() - interval '1 hour') >= 5 then
    return 'too_many';
  end if;

  select r.id into v_registration from public.customer_registrations r
    join public.stores s on s.id = r.store_id and s.active
    where r.email = p_email and (p_slug is null or s.slug = p_slug)
    order by r.created_at desc, r.id limit 1;
  if p_slug is not null then
    select s.id into v_store from public.stores s where s.slug = p_slug and s.active;
    if v_store is null or (p_full_name is not null and private.store_is_blocked(v_store)) then return 'invalid_store'; end if;
  end if;
  insert into private.customer_registration_challenges (id, store_id, email, full_name, phone, cnpj, code_hash, registration_id)
  values (p_id, v_store, p_email, case when v_registration is null then p_full_name end,
    case when v_registration is null then p_phone end, case when v_registration is null then p_cnpj end,
    case when v_registration is not null or p_full_name is not null then p_code_hash end, v_registration);
  return case when v_registration is not null or p_full_name is not null then 'send' else 'ignored' end;
end $_$;
