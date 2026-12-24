CREATE OR REPLACE FUNCTION public.set_application_priority(p_id uuid, p_priority boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  update public.applications set operator_priority = coalesce(p_priority, false) where id = p_id;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
end$$;
