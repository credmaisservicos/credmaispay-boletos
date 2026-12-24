CREATE OR REPLACE FUNCTION public.reserve_store_signup_document_upload(p_object_path text, p_ip_hash text DEFAULT NULL::text, p_data jsonb DEFAULT NULL::jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_id uuid;
  v_type text := coalesce(p_data ->> 'person_type', 'pj');
  v_document text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_object_path is not null and p_object_path !~ '^signup/[0-9a-f-]{36}[.](jpg|png|pdf)$' then
    raise exception 'invalid request' using errcode = '22023';
  end if;
  if p_ip_hash is not null then
    if p_ip_hash !~ '^[0-9a-f]{64}$'
      or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000
      or length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120
      or coalesce(p_data ->> 'responsible_email', '') !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      or not private.valid_store_signup_identity(p_data) then
      raise exception 'invalid data' using errcode = '22023';
    end if;
    if (v_type = 'pj' and p_object_path is null) or (v_type = 'pf' and p_object_path is not null) then
      raise exception 'cnpj card required' using errcode = '22023';
    end if;

    -- Counts both completed submissions and reservations, so concurrent uploads cannot bypass quota.
    perform pg_advisory_xact_lock(hashtext('store_signup_site'));
    if (select count(*) from public.store_signup_requests
        where origin = 'site' and ip_hash = p_ip_hash and submitted_at > now() - interval '1 day')
        + (select count(*) from public.store_signup_document_uploads
           where ip_hash = p_ip_hash and created_at > now() - interval '1 day') >= 3
      or (select count(*) from public.store_signup_requests
          where origin = 'site' and submitted_at > now() - interval '1 hour')
        + (select count(*) from public.store_signup_document_uploads
           where ip_hash is not null and created_at > now() - interval '1 hour') >= 30 then
      raise exception 'too many signups' using errcode = '22023';
    end if;
    v_document := coalesce(nullif(p_data ->> 'cnpj', ''), nullif(p_data ->> 'owner_cpf', ''));
    if v_document is not null and exists (
      select 1 from public.store_signup_requests r
      where r.status in ('pending', 'approved')
        and coalesce(nullif(r.data ->> 'cnpj', ''), nullif(r.data ->> 'owner_cpf', '')) = v_document
    ) then
      raise exception 'already submitted' using errcode = '22023';
    end if;
  elsif p_object_path is null or p_data is not null then
    raise exception 'invalid request' using errcode = '22023';
  end if;

  if p_object_path is not null and exists (
    select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = p_object_path
  ) then
    raise exception 'document path already exists' using errcode = '22023';
  end if;
  insert into public.store_signup_document_uploads (object_path, ip_hash)
  values (p_object_path, p_ip_hash)
  returning id into v_id;
  return v_id;
end; $_$;
