CREATE OR REPLACE FUNCTION public.submit_store_terms_representation(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_store_admin()) then raise exception 'unit administrator required' using errcode='42501'; end if;
  update public.store_terms_representation p set status='pending'
  where p.id=p_id and p.store_id=(select private.current_store_id()) and p.representative_id=(select auth.uid())
    and p.status='uploading' and p.created_at>=now()-interval '15 minutes'
    and exists(select 1 from storage.objects o where o.bucket_id='store-terms-representation' and o.name=p.object_path);
  if not found then raise exception 'representation upload unavailable' using errcode='55000'; end if;
end;
$$;
