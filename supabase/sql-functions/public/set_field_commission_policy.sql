CREATE OR REPLACE FUNCTION public.set_field_commission_policy(p_event text, p_days integer, p_cancellation text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_old jsonb;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if coalesce(p_event,'') not in ('accepted','entry_paid','first_installment') or coalesce(p_days,-1) not in (0,7,15,30)
    or coalesce(p_cancellation,'') not in ('review','retain','recovery_due') then
    raise exception 'invalid commission payment policy' using errcode='22023';
  end if;
  select jsonb_build_object('release_event',field_commission_trigger,'delay_days',field_commission_delay_days,
    'cancellation',field_commission_cancellation) into v_old from public.platform_settings where singleton for update;
  update public.platform_settings set field_commission_trigger=p_event,field_commission_delay_days=p_days,
    field_commission_cancellation=p_cancellation where singleton;
  insert into public.security_events(actor_id,event_type,details) values((select auth.uid()),'settings.changed',
    jsonb_build_object('area','field_commission_policy','previous',v_old,
      'new',jsonb_build_object('release_event',p_event,'delay_days',p_days,'cancellation',p_cancellation)));
end;
$$;
