CREATE OR REPLACE FUNCTION public.access_store_terms_representation(p_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_proof public.store_terms_representation;
begin
  if not (select private.operator_can('admin')) then return null; end if;
  select * into v_proof from public.store_terms_representation where id=p_id and status in ('pending','approved','rejected');
  if not found then return null; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_proof.store_id,(select auth.uid()),'store.terms_representation_accessed',jsonb_build_object('proof_id',p_id));
  return v_proof.object_path;
end;
$$;
