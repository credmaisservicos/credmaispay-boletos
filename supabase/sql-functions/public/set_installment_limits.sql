CREATE OR REPLACE FUNCTION public.set_installment_limits(p_default integer, p_by_segment jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('settings')) then raise exception 'admin required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_default is null or p_default not between 1 and 48 or p_by_segment is null or jsonb_typeof(p_by_segment) <> 'object'
    or exists (select 1 from jsonb_each(p_by_segment) e where jsonb_typeof(e.value) <> 'number' or (e.value)::integer not between 1 and 48) then
    raise exception 'invalid limits' using errcode = '22023';
  end if;
  update public.platform_settings set max_installments = p_default, max_installments_by_segment = p_by_segment where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('area', 'installment_limits', 'default', p_default, 'by_segment', p_by_segment));
end; $$;
