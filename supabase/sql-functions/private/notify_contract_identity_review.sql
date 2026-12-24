CREATE OR REPLACE FUNCTION private.notify_contract_identity_review() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_capture uuid; v_valid_until timestamptz;
begin
  if new.event_type = 'contract.identity_auto_checked'
    and new.details->>'approved' = 'false'
    and new.store_id is not null then
    begin v_capture := (new.details->>'capture_id')::uuid; exception when invalid_text_representation then v_capture := null; end;
    select e.valid_until into v_valid_until from private.contract_identity_verifications e where e.id=v_capture;
    perform private.notify_operators(new.store_id, 'contract.identity_review', '/operador/identidade', new.application_id,
      jsonb_build_object('capture_id', v_capture, 'valid_until', v_valid_until));
  end if;
  return new;
end;
$$;
