CREATE OR REPLACE FUNCTION public.set_auto_approval(p_enabled boolean, p_max_cents bigint, p_min_paid integer) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.require_settings_confirmation();
  if p_enabled is null or p_max_cents is null or p_max_cents not between 0 and 10000000
    or p_min_paid is null or p_min_paid not between 1 and 100 then raise exception 'invalid automatic approval policy' using errcode='23514'; end if;
  return private.request_financial_settings('automatic',null,jsonb_build_object('auto_approve_enabled',p_enabled,
    'auto_approve_max_cents',p_max_cents,'auto_approve_min_paid',p_min_paid));
end;
$$;
