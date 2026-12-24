CREATE OR REPLACE FUNCTION public.withdraw_store_terms_publication(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform private.require_store_terms_administrator();
  update public.store_terms_publications set withdrawn_at=now()
  where id=p_id and proposed_by=(select auth.uid()) and published_at is null and withdrawn_at is null;
  if not found then raise exception 'pending proposal unavailable' using errcode='42501'; end if;
end;
$$;
