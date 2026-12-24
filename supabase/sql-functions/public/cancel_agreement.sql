CREATE OR REPLACE FUNCTION public.cancel_agreement(p_agreement_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  perform private.lock_agreement_cancellation(p_agreement_id);
  if cardinality(private.agreement_cancellation_charge_ids(p_agreement_id))>0 then
    raise exception 'agreement charges must be closed first' using errcode='22023';
  end if;
  perform private.cancel_agreement_core(p_agreement_id,p_reason);
end;
$$;
