CREATE OR REPLACE FUNCTION public.contest_store_pix_change(p_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=(select private.current_store_id());
begin
  if not (select private.is_store_admin()) then raise exception 'store administrator required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  update private.store_pix_changes set contested_at=now()
  where id=p_id and store_id=v_store and activated_at is null and contested_at is null;
  if not found then return false; end if;
  update private.dual_approvals set invalidated_at=now() where action='store_pix_change' and object_id=p_id
    and approved_at is null and invalidated_at is null;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,(select auth.uid()),'store.pix_change_contested',jsonb_build_object('request_id',p_id));
  return true;
end;
$$;
