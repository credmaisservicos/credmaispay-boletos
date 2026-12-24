CREATE OR REPLACE FUNCTION public.customer_rate_purchase(p_token text, p_sale_id uuid, p_store_stars integer, p_service_stars integer, p_comment text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token); v_store uuid;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_store_stars not between 1 and 5 or p_service_stars not between 1 and 5 then return 'invalid'; end if;
  select s.store_id into v_store from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = p_sale_id and c.cpf = v_cpf;
  if v_store is null then return 'invalid'; end if;
  insert into public.customer_ratings (cpf, sale_id, store_id, store_stars, service_stars, comment)
  values (v_cpf, p_sale_id, v_store, p_store_stars, p_service_stars, nullif(left(trim(coalesce(p_comment, '')), 1000), ''))
  on conflict (cpf, sale_id) do update set store_stars = excluded.store_stars, service_stars = excluded.service_stars, comment = excluded.comment, created_at = now();
  perform private.notify_store(v_store, 'customer.rating', '/loja/avaliacoes', null, jsonb_build_object('stars', p_store_stars));
  return 'ok';
end; $$;
