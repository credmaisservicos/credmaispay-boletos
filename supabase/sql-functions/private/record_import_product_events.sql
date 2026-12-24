CREATE OR REPLACE FUNCTION private.record_import_product_events() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_role text;
  v_properties jsonb:=jsonb_build_object('kind',new.kind,'origin',new.origin);
begin
  if new.parent_job_id is not null or current_setting('app.import_bulk_child',true)='1'
    or new.store_id is distinct from (select private.current_store_id()) or not private.feature_enabled('metricas_de_uso') then return null; end if;
  select u.role::text into v_role from private.active_unit() u limit 1;
  if tg_op='INSERT' then
    insert into private.product_events(event,panel,store_id,actor_role,properties)
    values ('import.started','loja',new.store_id,v_role,v_properties);
    return null;
  end if;
  if old.status<>new.status and new.status='completed' then
    insert into private.product_events(event,panel,store_id,actor_role,properties)
    values ('import.completed','loja',new.store_id,v_role,v_properties);
  end if;
  if old.rejected_rows=0 and (new.rejected_rows>0 or (old.status<>new.status and new.status='failed')) then
    insert into private.product_events(event,panel,store_id,actor_role,properties)
    values ('import.with_errors','loja',new.store_id,v_role,v_properties);
  end if;
  return null;
exception when check_violation then
  -- An unavailable partition or incompatible metric cannot stop a store import.
  return null;
end;
$$;
