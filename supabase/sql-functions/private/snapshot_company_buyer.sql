CREATE OR REPLACE FUNCTION private.snapshot_company_buyer() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_app public.applications;
begin
  if tg_op = 'UPDATE' then
    if new.buyer_company is distinct from old.buyer_company then
      raise exception 'sale company buyer cannot change' using errcode = '55000';
    end if;
    return new;
  end if;
  select * into v_app from public.applications where id=new.application_id and store_id=new.store_id;
  if v_app.buyer_company is null then
    new.buyer_company := null;
  else
    if v_app.company_rep_verification->>'representative_name' is null
      or v_app.company_rep_verification->>'representative_cpf' is null then
      raise exception 'company representative must be verified' using errcode = '42501';
    end if;
    new.buyer_company := v_app.buyer_company || jsonb_build_object(
      'representative_name',v_app.company_rep_verification->>'representative_name',
      'representative_cpf',v_app.company_rep_verification->>'representative_cpf'
    );
  end if;
  return new;
end; $$;
