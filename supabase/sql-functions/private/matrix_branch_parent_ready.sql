CREATE OR REPLACE FUNCTION private.matrix_branch_parent_ready(p_store public.stores) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select coalesce(p_store.active and p_store.parent_store_id is null and p_store.segment='otica'
    and p_store.payout_method='pix' and nullif(btrim(p_store.payout_destination),'') is not null
    and p_store.payout_pix_key_type in ('CPF','CNPJ','EMAIL','PHONE','RANDOM'),false);
$$;
