CREATE OR REPLACE FUNCTION public.submit_application(p_application_id uuid, p_documents jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) and not (
    (select private.unit_can_upload_application((select private.current_store_id())::text, p_application_id::text))
    or ((select private.store_can('propostas_complementar')) and (select private.can_see_application(p_application_id)))
    or ((select private.store_can('propostas_criar')) and exists (select 1 from public.applications a
      where a.id = p_application_id and a.store_id = (select private.current_store_id())
        and a.created_by = (select auth.uid()) and a.status = 'submitted'))
  ) then
    raise exception 'application not editable' using errcode = '42501';
  end if;
  perform private.submit_application_impl(p_application_id, p_documents);
end;
$$;
