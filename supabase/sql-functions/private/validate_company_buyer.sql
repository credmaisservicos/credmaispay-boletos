CREATE OR REPLACE FUNCTION private.validate_company_buyer() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
  if tg_table_name = 'applications' then
    if tg_op = 'INSERT' then
      new.company_rep_verification := null;
    elsif old.submitted_at is not null and new.buyer_company is distinct from old.buyer_company then
      raise exception 'submitted company buyer cannot change' using errcode = '55000';
    end if;
    if new.buyer_company is not null and new.status = 'approved' then
      if (select auth.role()) is distinct from 'authenticated'
        or new.company_rep_verification->>'verified_by' is distinct from (select auth.uid())::text then
        if tg_op = 'INSERT' or old.status is distinct from 'approved' then
          raise exception 'company representative must be verified' using errcode = '42501';
        end if;
      end if;
    end if;
    if tg_op = 'UPDATE' and new.buyer_company is not distinct from old.buyer_company then return new; end if;
  end if;
  if new.buyer_company is null then return new; end if;
  if jsonb_typeof(new.buyer_company) is distinct from 'object'
    or not exists(select 1 from public.stores where id=new.store_id and segment='pneus' and active)
    or jsonb_typeof(new.buyer_company->'cnpj') is distinct from 'string'
    or coalesce(new.buyer_company->>'cnpj','') !~ '^[0-9A-Z]{12}[0-9]{2}$'
    or not private.valid_cnpj(new.buyer_company->>'cnpj')
    or jsonb_typeof(new.buyer_company->'legal_name') is distinct from 'string'
    or length(trim(new.buyer_company->>'legal_name')) not between 3 and 180
    or new.buyer_company->>'legal_name' ~ '[[:cntrl:]{}]'
    or jsonb_typeof(new.buyer_company->'address') is distinct from 'string'
    or length(trim(new.buyer_company->>'address')) not between 5 and 300
    or new.buyer_company->>'address' ~ '[[:cntrl:]{}]' then
    raise exception 'invalid company buyer' using errcode = '22023';
  end if;
  new.buyer_company := jsonb_build_object('cnpj',new.buyer_company->>'cnpj',
    'legal_name',trim(new.buyer_company->>'legal_name'),'address',trim(new.buyer_company->>'address'));
  return new;
end; $_$;
