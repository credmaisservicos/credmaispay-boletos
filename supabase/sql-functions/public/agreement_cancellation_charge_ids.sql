CREATE OR REPLACE FUNCTION public.agreement_cancellation_charge_ids(p_agreement_id uuid) RETURNS text[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  perform private.lock_agreement_cancellation(p_agreement_id);
  return private.agreement_cancellation_charge_ids(p_agreement_id);
end;
$$;
