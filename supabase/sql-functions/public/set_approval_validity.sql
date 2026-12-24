CREATE OR REPLACE FUNCTION public.set_approval_validity(p_days integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_days not between 1 and 30 then raise exception 'invalid days' using errcode = '22023'; end if;
  update public.platform_settings set approval_valid_days = p_days, updated_by = (select auth.uid()), updated_at = now() where singleton;
end; $$;
