CREATE OR REPLACE FUNCTION public.public_store_products(p_slug text) RETURNS TABLE(name text, price_cents bigint, entry_cents bigint, installment_count integer, payment_frequency text, category text, photo_path text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.name, p.price_cents, p.entry_cents, p.installment_count, p.payment_frequency, p.category, p.photo_paths[1]
  from public.store_products p join public.stores s on s.id = p.store_id
  where s.slug = lower(p_slug) and s.active and p.active order by p.name limit 60
$$;
