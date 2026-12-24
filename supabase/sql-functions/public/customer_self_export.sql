CREATE OR REPLACE FUNCTION public.customer_self_export(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_data jsonb:=private.customer_self_export_before_repurchase_consent(p_token);
begin
  if v_data is null then return null; end if;
  return v_data||jsonb_build_object('convites_de_recompra_whatsapp',coalesce((
    select jsonb_agg(jsonb_build_object('store_id',e.store_id,'unit_label',e.unit_label,'allowed',e.allowed,
      'consent_version',e.consent_version,'recorded_at',e.recorded_at) order by e.recorded_at,e.store_id,e.revision)
    from private.customer_repurchase_consent_events e join public.customers c on c.id=e.customer_id and c.store_id=e.store_id
    where c.cpf=v_data->>'cpf'),'[]'::jsonb));
end $$;
