CREATE OR REPLACE FUNCTION private.apply_contract_identity_default() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select s.contract_identity_required from public.platform_settings s where s.singleton) then
    new.identity_required:=true;
  end if;
  return new;
end;
$$;
