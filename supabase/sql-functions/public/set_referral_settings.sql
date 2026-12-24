CREATE OR REPLACE FUNCTION public.set_referral_settings(p_enabled boolean, p_benefit text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_benefit text := nullif(trim(coalesce(p_benefit, '')), '');
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  if p_enabled is null or (v_benefit is not null and length(v_benefit) not between 3 and 160) or (p_enabled and v_benefit is null) then
    raise exception 'invalid referral settings' using errcode = '22023';
  end if;
  update public.platform_settings set referral_enabled = p_enabled, referral_benefit_text = v_benefit,
    updated_by = (select auth.uid()), updated_at = now() where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('referral_enabled', p_enabled, 'referral_benefit_text', v_benefit));
end; $$;
