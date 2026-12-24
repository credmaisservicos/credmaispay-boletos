CREATE OR REPLACE FUNCTION private.close_pix_auto_operation_for_terminal_authorization() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status in ('refused','cancelled','expired') and old.status is distinct from new.status then
    update public.asaas_operations set state='rejected',remote_id=null,
      result=result||jsonb_build_object('authorization_terminal_status',new.status),updated_at=now()
    where environment=new.environment and kind='authorization'
      and target_reference='pix-auto-entry:'||new.sale_id::text and state in ('creating','created','uncertain');
  end if;
  return new;
end;
$$;
