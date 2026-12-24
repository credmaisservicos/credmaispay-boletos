CREATE OR REPLACE FUNCTION private.bureau_apply_reuse(p_id uuid, p_source public.bureau_consultations, p_items text[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.bureau_consultations set
    status = 'concluido', finished_at = now(), provider_cost_cents = 0, sandbox = p_source.sandbox,
    reused_from = p_source.id, cached_at = p_source.finished_at, provider_ref = p_source.provider_id,
    results = (select coalesce(jsonb_agg(r), '[]'::jsonb) from jsonb_array_elements(p_source.results) r where r ->> 'item' = any(p_items))
  where id = p_id;
end; $$;
