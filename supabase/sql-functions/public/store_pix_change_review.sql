CREATE OR REPLACE FUNCTION public.store_pix_change_review(p_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('status',private.store_pix_change_status(c),'external',c.pix_key_type not in ('CPF','CNPJ'))
  from private.store_pix_changes c where c.id=p_id and c.activated_at is null and c.contested_at is null
    and (select private.operator_can('finance')) and (select private.recent_mfa(300));
$$;
