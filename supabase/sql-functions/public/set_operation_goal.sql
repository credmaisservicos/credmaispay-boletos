CREATE OR REPLACE FUNCTION public.set_operation_goal(p_cents bigint) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('settings')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.platform_settings set operation_goal_cents = case when coalesce(p_cents, 0) > 0 then p_cents end, updated_by = (select auth.uid()), updated_at = now() where singleton;
end; $$;
