CREATE OR REPLACE FUNCTION public.remove_cpf_restriction(p_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'reason required' using errcode = '22023'; end if;
  update public.cpf_restrictions set removed_at = now(), removed_by = (select auth.uid()), removed_reason = trim(p_reason)
  where id = p_id and removed_at is null;
  if not found then raise exception 'restriction not found' using errcode = '22023'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'restriction.removed', jsonb_build_object('restriction_id', p_id));
end;
$$;
