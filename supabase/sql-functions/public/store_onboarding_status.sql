CREATE OR REPLACE FUNCTION public.store_onboarding_status() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'contrato',case when coalesce(p.enabled,false) then exists(
      select 1 from private.applicable_store_terms_document(s.id,s.parent_store_id is not null) d
      join public.store_terms_acceptances a on a.document_id=d.id and a.store_id=s.id
    ) else coalesce(o.items->'contrato'='true'::jsonb,false) end,
    'documentos',coalesce(o.items->'documentos'='true'::jsonb,false),
    'treinamento',coalesce(o.items->'treinamento'='true'::jsonb,false),
    'material',coalesce(o.items->'material'='true'::jsonb,false),
    'visita',coalesce(o.items->'visita'='true'::jsonb,false),
    'payout_status',case when private.store_payout_identity_verified(s.id) then 'verified'
      when nullif(btrim(s.payout_destination),'') is null then 'missing' else 'unverified' end,
    'payout_required',private.store_payout_verification_required(s.id)
  )
  from public.stores s left join public.store_onboarding o on o.store_id=s.id
  left join public.store_terms_pilot p on p.store_id=s.id
  where s.id=(select private.current_store_id()) and s.active and (select private.is_store_admin());
$$;
