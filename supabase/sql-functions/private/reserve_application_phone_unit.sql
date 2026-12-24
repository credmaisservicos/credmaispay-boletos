CREATE OR REPLACE FUNCTION private.reserve_application_phone_unit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_unit public.store_phone_units; v_reserved public.applications; v_valid_until date; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if new.status='submitted' and old.status is distinct from new.status then
    if exists(select 1 from public.store_products p join public.stores s on s.id=p.store_id
      where p.id=new.product_id and p.store_id=new.store_id and p.imei_tracked and s.segment='celulares') then
      if new.phone_unit_id is null then raise exception 'select an IMEI for this cellular product' using errcode='P0I01'; end if;
      select * into v_unit from public.store_phone_units u where u.id=new.phone_unit_id and u.store_id=new.store_id
        and u.product_id=new.product_id and u.variant_id is not distinct from new.variant_id for update;
      if not found or v_unit.sale_id is not null then raise exception 'IMEI is unavailable or does not match the product' using errcode='P0I02'; end if;
      if v_unit.reserved_application_id is not null and v_unit.reserved_application_id<>new.id then
        select a.* into v_reserved from public.applications a where a.id=v_unit.reserved_application_id and a.store_id=new.store_id;
        if not found then raise exception 'IMEI reservation conflict' using errcode='P0I02'; end if;
        if v_reserved.status='approved' then
          select d.valid_until into v_valid_until from public.application_decisions d where d.application_id=v_reserved.id and d.action='approved'
            order by d.created_at desc,d.id desc limit 1;
        end if;
        if v_reserved.status not in ('rejected','cancelled','expired','sale_completed')
          and not (v_reserved.status='approved' and coalesce(v_valid_until<v_today,false)) then
          raise exception 'IMEI is already reserved' using errcode='P0I02';
        end if;
      end if;
      update public.store_phone_units set reserved_application_id=new.id where id=v_unit.id;
    elsif new.phone_unit_id is not null then
      raise exception 'IMEI selected for a product without IMEI control' using errcode='22023';
    end if;
  end if;
  return new;
end; $$;
