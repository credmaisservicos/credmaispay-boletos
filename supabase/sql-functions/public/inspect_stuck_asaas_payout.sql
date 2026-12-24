CREATE OR REPLACE FUNCTION public.inspect_stuck_asaas_payout(p_payout_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  return private.stuck_payout_snapshot(p_payout_id);
end;
$$;
