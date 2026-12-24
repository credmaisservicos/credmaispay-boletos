CREATE OR REPLACE FUNCTION private.customer_similarity_legacy_review() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.similar_customer_dismissals; v_digest bytea;
begin
  v_row:=case when tg_op='DELETE' then old else new end;
  v_digest:=private.customer_similarity_digest(v_row.reason,case when v_row.reason='telefone' then private.customer_similarity_phone(v_row.match_key)
    else regexp_replace(lower(btrim(v_row.match_key)),'[[:space:]]+',' ','g') end);
  if tg_op='DELETE' then
    delete from private.customer_similarity_dismissals where reason=v_row.reason and digest=v_digest and people_proof is null;
  else
    insert into private.customer_similarity_dismissals(reason,digest,dismissed_by,created_at)
    values(v_row.reason,v_digest,v_row.dismissed_by,v_row.created_at) on conflict do nothing;
  end if;
  return null;
end $$;
