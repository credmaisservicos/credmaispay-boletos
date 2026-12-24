CREATE OR REPLACE FUNCTION public.apply_store_company_contact_import(p_rows jsonb, p_basis_confirmed boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_actor uuid := auth.uid();
  v_fields jsonb;
  v_plan jsonb;
  v_cnpj text;
  v_phone text;
  v_email text;
  v_action text;
  v_duplicate boolean;
  v_count integer;
  v_created integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_rejected integer := 0;
  v_inserted integer;
begin
  if v_actor is null or v_store is null or not (select private.store_can('clientes_importar')) then
    raise exception 'company import access required' using errcode='42501';
  end if;
  if p_basis_confirmed is distinct from true then raise exception 'store declaration required' using errcode='22023'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'invalid company import batch' using errcode='22023'; end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144 then
    raise exception 'invalid company import batch' using errcode='22023';
  end if;

  for v_fields in select value from jsonb_array_elements(p_rows) with ordinality order by ordinality loop
    v_plan := private.plan_store_company_contact_import(v_store,v_fields);
    v_cnpj := coalesce(v_plan->>'cnpj',upper(regexp_replace(coalesce(v_fields->>'cnpj',''), '[^0-9A-Za-z]', '', 'g')));
    select count(*)>1 into v_duplicate from jsonb_array_elements(p_rows) x
      where upper(regexp_replace(coalesce(x.value->>'cnpj',''), '[^0-9A-Za-z]', '', 'g'))=v_cnpj and v_cnpj<>'';
    if v_duplicate or v_plan ? 'error' then
      v_rejected := v_rejected+1;
      continue;
    end if;
    v_action := v_plan->>'action';
    v_phone := nullif(v_plan->>'phone','');
    v_email := nullif(v_plan->>'email','');
    if v_action='create' then
      insert into public.store_company_contacts(store_id,cnpj,name,phone,email,created_by,updated_by)
      values(v_store,v_cnpj,v_plan->>'name',v_phone,v_email,v_actor,v_actor)
      on conflict(store_id,cnpj) do nothing;
      get diagnostics v_inserted=row_count;
      if v_inserted=1 then v_created := v_created+1;
      else
        update public.store_company_contacts set
          phone=coalesce(nullif(phone,''),v_phone), email=coalesce(nullif(email,''),v_email),
          updated_by=v_actor, updated_at=now()
        where store_id=v_store and cnpj=v_cnpj
          and ((select private.store_sees_all()) or created_by=v_actor)
          and ((nullif(phone,'') is null and v_phone is not null) or (nullif(email,'') is null and v_email is not null));
        get diagnostics v_count=row_count;
        if v_count>0 then v_updated := v_updated+1; else v_skipped := v_skipped+1; end if;
      end if;
    elsif v_action='update' then
      update public.store_company_contacts set
        phone=coalesce(nullif(phone,''),v_phone), email=coalesce(nullif(email,''),v_email),
        updated_by=v_actor, updated_at=now()
      where store_id=v_store and cnpj=v_cnpj
        and ((select private.store_sees_all()) or created_by=v_actor)
        and ((nullif(phone,'') is null and v_phone is not null) or (nullif(email,'') is null and v_email is not null));
      get diagnostics v_count=row_count;
      if v_count>0 then v_updated := v_updated+1; else v_skipped := v_skipped+1; end if;
    else v_skipped := v_skipped+1;
    end if;
  end loop;

  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'import.company_contacts_applied',jsonb_build_object(
    'total',jsonb_array_length(p_rows),'created',v_created,'updated',v_updated,'skipped',v_skipped,
    'rejected',v_rejected,'legal_basis_code','declared_by_store'));
  return jsonb_build_object('total',jsonb_array_length(p_rows),'created',v_created,'updated',v_updated,
    'skipped',v_skipped,'rejected',v_rejected);
end;
$$;
