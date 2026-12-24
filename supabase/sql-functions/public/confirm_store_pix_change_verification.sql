CREATE OR REPLACE FUNCTION public.confirm_store_pix_change_verification(p_id uuid, p_proof text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store public.stores;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select s.* into v_store from public.stores s join private.store_pix_changes c on c.store_id=s.id where c.id=p_id for share of s;
  update private.store_pix_changes set checked_at=now()
  where id=p_id and contested_at is null and activated_at is null and pix_key_type in ('EMAIL','PHONE','RANDOM')
    and store_snapshot_sha256=p_proof and p_proof=private.store_pix_change_snapshot(v_store);
  return found;
end;
$$;
