CREATE OR REPLACE FUNCTION private.set_agreement_max_discount(p_bps integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_bps is null or p_bps not between 0 and 10000 then raise exception 'invalid value' using errcode = '22023'; end if;
  update public.platform_settings set agreement_max_discount_bps = p_bps, updated_by = (select auth.uid()), updated_at = now() where singleton;
end $$;
