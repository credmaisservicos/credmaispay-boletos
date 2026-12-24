CREATE OR REPLACE FUNCTION public.field_opportunity_submit(p_id uuid, p_cpf text, p_consent boolean, p_hash text) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select public.field_opportunity_submit(p_id, p_cpf, p_consent, p_hash, null::jsonb);
$$;

CREATE OR REPLACE FUNCTION public.field_opportunity_submit(p_id uuid, p_cpf text, p_consent boolean, p_hash text, p_buyer_company jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_row public.field_opportunities;
  v_result jsonb;
begin
  select * into v_row from public.field_opportunities where id = p_id for update;
  if not found or not private.field_module_access(v_row.team_id, v_row.owner_id)
    or v_row.owner_id is distinct from (select private.current_field_agent()) then
    raise exception 'opportunity owner required' using errcode = '42501';
  end if;
  if v_row.pre_application_id is not null then return jsonb_build_object('error', 'already_sent'); end if;
  v_result := public.submit_field_pre_application(v_row.store_slug,
    jsonb_build_object('full_name', v_row.full_name, 'phone', v_row.phone, 'product', v_row.interest,
      'cpf', p_cpf, 'consent', p_consent)
    || case when p_buyer_company is null then '{}'::jsonb else jsonb_build_object('buyer_company', p_buyer_company) end,
    p_hash);
  if v_result->>'id' is not null then
    update public.field_opportunities set pre_application_id = (v_result->>'id')::uuid, updated_at = now() where id = p_id;
  end if;
  return v_result;
end;
$$;
