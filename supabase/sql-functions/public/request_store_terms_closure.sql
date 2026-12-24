CREATE OR REPLACE FUNCTION public.request_store_terms_closure(p_acceptance_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_context jsonb;
begin
  v_context:=public.store_terms_closure_context();
  if v_context is null or (v_context->>'acceptance_id')::uuid is distinct from p_acceptance_id then
    raise exception 'closure request unavailable for this store' using errcode='42501';
  end if;
  insert into private.store_terms_closure_requests(store_id,acceptance_id,requested_by) values(v_store,p_acceptance_id,v_actor)
  on conflict(store_id) do nothing;
  if found then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store,v_actor,'store.terms_closure_requested',jsonb_build_object('acceptance_id',p_acceptance_id));
  end if;
  return true;
end;
$$;
