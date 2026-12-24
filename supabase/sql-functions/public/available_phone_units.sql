CREATE OR REPLACE FUNCTION public.available_phone_units(p_product_ids uuid[], p_application_id uuid DEFAULT NULL::uuid) RETURNS TABLE(id uuid, product_id uuid, variant_id uuid, imei_suffix text, reserved_by_application boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id()); v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_store is null or not (select private.store_can('propostas_criar')) then raise exception 'store access required' using errcode = '42501'; end if;
  if coalesce(cardinality(p_product_ids),0) > 200 then raise exception 'too many products' using errcode = '22023'; end if;
  if p_application_id is not null and not exists (select 1 from public.applications a where a.id=p_application_id and a.store_id=v_store
    and a.status in ('draft','needs_information')) then raise exception 'application not editable' using errcode = '42501'; end if;
  return query
    select u.id, u.product_id, u.variant_id,
      right(u.imei_primary,4) || case when u.imei_secondary is null then '' else ' / ' || right(u.imei_secondary,4) end,
      u.reserved_application_id=p_application_id
    from public.store_phone_units u
    join public.store_products p on p.id=u.product_id and p.store_id=u.store_id and p.imei_tracked
    where u.store_id=v_store and u.product_id=any(coalesce(p_product_ids,'{}'::uuid[])) and u.sale_id is null
      and (u.reserved_application_id is null or u.reserved_application_id=p_application_id or exists (
        select 1 from public.applications a where a.id=u.reserved_application_id and a.store_id=v_store
          and (a.status in ('rejected','cancelled','expired','sale_completed') or (a.status='approved' and exists (
            select 1 from public.application_decisions d where d.application_id=a.id and d.action='approved'
              and d.valid_until<v_today and d.created_at=(select max(dx.created_at) from public.application_decisions dx where dx.application_id=a.id and dx.action='approved'))))
      ))
    order by p.name,u.imei_primary limit 5000;
end; $$;
