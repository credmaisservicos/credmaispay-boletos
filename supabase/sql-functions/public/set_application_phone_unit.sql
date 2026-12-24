CREATE OR REPLACE FUNCTION public.set_application_phone_unit(p_application_id uuid, p_phone_unit_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id()); v_app public.applications; v_old uuid;
begin
  if v_store is null or not ((select private.store_can('propostas_criar')) or (select private.store_can('propostas_complementar'))) then raise exception 'store access required' using errcode='42501'; end if;
  select * into v_app from public.applications where id=p_application_id and store_id=v_store and status in ('draft','needs_information') for update;
  if not found then raise exception 'application not editable' using errcode='P0S01'; end if;
  if not exists(select 1 from public.stores s where s.id=v_store and s.segment='celulares') then
    if p_phone_unit_id is not null then raise exception 'IMEI selection is only available for cellular stores' using errcode='42501'; end if;
  end if;
  if exists(select 1 from public.store_products p where p.id=v_app.product_id and p.store_id=v_store and p.imei_tracked) then
    -- A draft may be saved before the seller chooses an IMEI. Submission enforces it.
    null;
  elsif p_phone_unit_id is not null then raise exception 'this product does not use IMEI tracking' using errcode='22023';
  end if;
  if p_phone_unit_id is not null and not exists(select 1 from public.store_phone_units u where u.id=p_phone_unit_id
    and u.store_id=v_store and u.product_id=v_app.product_id and u.variant_id is not distinct from v_app.variant_id and u.sale_id is null
    and (u.reserved_application_id is null or u.reserved_application_id=p_application_id or exists(
      select 1 from public.applications a where a.id=u.reserved_application_id and a.store_id=v_store
        and (a.status in ('rejected','cancelled','expired','sale_completed') or (a.status='approved' and exists (
          select 1 from public.application_decisions d where d.application_id=a.id and d.action='approved' and d.valid_until<(now() at time zone 'America/Sao_Paulo')::date
            and d.created_at=(select max(dx.created_at) from public.application_decisions dx where dx.application_id=a.id and dx.action='approved'))))
    ))) then raise exception 'IMEI is unavailable or does not match the selected product variation' using errcode='P0I02'; end if;
  v_old:=v_app.phone_unit_id;
  if v_old is distinct from p_phone_unit_id then
    if v_old is not null then update public.store_phone_units set reserved_application_id=null where id=v_old and reserved_application_id=p_application_id and sale_id is null; end if;
    update public.applications set phone_unit_id=p_phone_unit_id,updated_at=now() where id=p_application_id;
  end if;
end; $$;
