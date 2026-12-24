CREATE OR REPLACE FUNCTION public.preview_store_company_contact_import(p_rows jsonb, p_basis_confirmed boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_store uuid := (select private.current_store_id());
  v_rows jsonb;
  v_total integer;
  v_rejected integer;
begin
  if auth.uid() is null or v_store is null or not (select private.store_can('clientes_importar')) then
    raise exception 'company import access required' using errcode='42501';
  end if;
  if p_basis_confirmed is distinct from true then raise exception 'store declaration required' using errcode='22023'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'invalid company import batch' using errcode='22023'; end if;
  if jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>262144 then
    raise exception 'invalid company import batch' using errcode='22023';
  end if;

  with source as materialized (
    select value fields, ordinality::integer row_number,
      upper(regexp_replace(coalesce(value->>'cnpj',''), '[^0-9A-Za-z]', '', 'g')) normalized_cnpj
    from jsonb_array_elements(p_rows) with ordinality
  ), planned as materialized (
    select s.*, private.plan_store_company_contact_import(v_store,s.fields) plan,
      count(*) over(partition by normalized_cnpj) duplicate_count
    from source s
  ), final as (
    select row_number,
      jsonb_build_object(
        'line',case when fields->>'line' ~ '^[1-9][0-9]{0,7}$' then (fields->>'line')::integer else row_number end,
        'name',coalesce(plan->>'name',fields->>'name'),
        'cnpj',coalesce(plan->>'cnpj',normalized_cnpj),
        'action',case when duplicate_count>1 or plan ? 'error' then null else plan->>'action' end,
        'error',case when duplicate_count>1 and normalized_cnpj<>'' then 'duplicate_cnpj' else plan->>'error' end,
        'phone',plan->>'phone','email',plan->>'email') preview_row
    from planned
  )
  select count(*)::integer,
    count(*) filter(where preview_row->>'error' is not null)::integer,
    jsonb_agg(preview_row order by row_number)
    into v_total,v_rejected,v_rows from final;
  return jsonb_build_object('total',v_total,'rejected',v_rejected,'rows',coalesce(v_rows,'[]'::jsonb));
end;
$_$;
