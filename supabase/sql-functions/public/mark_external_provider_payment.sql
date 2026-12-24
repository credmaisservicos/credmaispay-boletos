CREATE OR REPLACE FUNCTION public.mark_external_provider_payment(p_provider text, p_event_id text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  update public.provider_webhook_events set outcome='external_payment'
  where provider=p_provider and event_id=p_event_id and outcome='unknown_charge';
  return found;
end;
$$;
