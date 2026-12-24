CREATE OR REPLACE FUNCTION public.save_contract_template(p_body text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_version integer;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_body is null or length(trim(p_body)) not between 50 and 50000 then
    raise exception 'invalid template' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(array['{{total_a_prazo}}', '{{parcelas}}', '{{vencimentos}}', '{{multa}}', '{{juros}}',
      '{{cet_anual}}', '{{credora}}', '{{documento_credora}}']) as required(field)
    where strpos(p_body, field) = 0
  ) then
    raise exception 'contract template missing required fields' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(20261106, 121);
  select coalesce(max(version), 0) + 1 into v_version from public.contract_templates;
  insert into public.contract_templates(version, body, created_by) values(v_version, trim(p_body), (select auth.uid()));
  insert into public.audit_events(actor_id, event_type, details)
  values((select auth.uid()), 'contract.template_saved', jsonb_build_object('version', v_version));
  return v_version;
end; $$;
