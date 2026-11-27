create function public.read_store_api_product(p_key_id uuid,p_sku text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select k.store_id into v_store from private.api_keys k join public.stores s on s.id=k.store_id and s.active
    join private.store_api_runtime r on r.singleton and r.environment=k.environment
    where k.id=p_key_id and k.revoked_at is null and k.plan_code is not null and 'produtos:ler'=any(k.scopes);
  if v_store is null or coalesce(private.store_is_blocked(v_store),true) then
    raise exception 'catalog scope required' using errcode='42501';
  end if;
  if p_sku is null or length(btrim(p_sku)) not between 1 and 60 or p_sku~'[[:cntrl:]]' then
    raise exception 'invalid SKU' using errcode='22023';
  end if;
  return (select jsonb_build_object('id',p.id,'name',p.name,'sku',p.sku,'brand',p.brand,'barcode',p.barcode,
    'price_cents',p.price_cents,'active',p.active) from public.store_products p
    where p.store_id=v_store and lower(p.sku)=lower(btrim(p_sku)));
end;
$$;

revoke all on function public.read_store_api_product(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.read_store_api_product(uuid,text) to service_role;
notify pgrst,'reload schema';
