CREATE OR REPLACE FUNCTION public.set_field_seller_rate(p_coordinator_id uuid, p_rate_bps integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_rate_bps is null or p_rate_bps not between 0 and 3000 then raise exception 'invalid rate' using errcode = '22023'; end if;
  update public.field_agents set seller_rate_bps = p_rate_bps, updated_at = now() where user_id = p_coordinator_id and kind = 'coordinator';
  if not found then raise exception 'coordinator not found' using errcode = 'P0002'; end if;
end; $$;
