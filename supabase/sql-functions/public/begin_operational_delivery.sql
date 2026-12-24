CREATE OR REPLACE FUNCTION public.begin_operational_delivery(p_id uuid, p_token uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.operational_deliveries set status = 'sending', updated_at = now()
    where id = p_id and claim_token = p_token and status = 'reserved' and updated_at >= now() - interval '10 minutes';
  return found;
end; $$;
