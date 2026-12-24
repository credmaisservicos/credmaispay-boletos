CREATE OR REPLACE FUNCTION private.customer_similarity_enqueue() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into private.customer_similarity_refresh_queue(customer_id)
  values(case when tg_op='DELETE' then old.id else new.id end)
  on conflict(customer_id) do update set queued_at=excluded.queued_at;
  return null;
end $$;
