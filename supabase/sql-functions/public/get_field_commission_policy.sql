CREATE OR REPLACE FUNCTION public.get_field_commission_policy() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  return (select jsonb_build_object('release_event',s.field_commission_trigger,'delay_days',s.field_commission_delay_days,
    'cancellation',s.field_commission_cancellation) from public.platform_settings s where s.singleton);
end;
$$;
