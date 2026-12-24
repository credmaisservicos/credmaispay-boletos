CREATE OR REPLACE FUNCTION public.read_store_pix_change_verification(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_result jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select jsonb_build_object('type',c.pix_key_type,'key',c.pix_key,'document',private.store_pix_holder_document(s),
    'proof',c.store_snapshot_sha256) into v_result
  from private.store_pix_changes c join public.stores s on s.id=c.store_id
  where c.id=p_id and c.contested_at is null and c.activated_at is null and c.pix_key_type in ('EMAIL','PHONE','RANDOM')
    and c.store_snapshot_sha256=private.store_pix_change_snapshot(s);
  return v_result;
end;
$$;
