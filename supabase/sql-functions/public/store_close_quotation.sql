CREATE OR REPLACE FUNCTION public.store_close_quotation(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_module_access('agenda_editar');
begin
  update public.store_quotations set stage='closed',updated_at=now() where id=p_id and store_id=v_store and stage in ('open','sent','closed') and (private.store_sees_all() or created_by=(select auth.uid()));
  if not found then raise exception 'quotation access denied' using errcode='42501'; end if;
end; $$;
