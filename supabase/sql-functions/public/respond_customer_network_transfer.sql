CREATE OR REPLACE FUNCTION public.respond_customer_network_transfer(p_token text, p_transfer_id uuid, p_accept boolean, p_version integer) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token); v_case private.network_customer_transfers;
  v_session uuid; v_status text; v_event text;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_accept is null or p_version is distinct from 1 then return 'invalid'; end if;
  select t.* into v_case from private.network_customer_transfers t
  join public.customers c on c.id=t.source_customer_id and c.store_id=t.source_store_id and c.cpf=v_cpf
  where t.id=p_transfer_id for update of t;
  if not found then return 'unavailable'; end if;
  if (v_case.status='consented' and p_accept) or (v_case.status='declined' and not p_accept) then return v_case.status; end if;
  if v_case.status not in ('awaiting_consent','consented') then return 'unavailable'; end if;

  if p_accept then
    if not exists(select 1 from public.stores src join public.stores dst on dst.id=v_case.destination_store_id
      join public.stores m on m.id=v_case.matrix_id
      join public.customers c on c.id=v_case.source_customer_id and c.store_id=src.id and c.archived_at is null and c.full_name<>'Titular anonimizado'
      where src.id=v_case.source_store_id and src.active and dst.active and m.active
        and src.parent_store_id=m.id and dst.parent_store_id=m.id) then return 'unavailable'; end if;
    select id into v_session from public.customer_sessions where token_hash=encode(extensions.digest(p_token,'sha256'),'hex') and cpf=v_cpf;
    if not found then return 'invalid_session'; end if;
    update private.network_customer_transfers set status='consented',responded_at=now(),consented_at=now(),consent_version=p_version,
      consent_session_id=v_session where id=v_case.id;
    v_status:='consented'; v_event:='customer.network_transfer_consented';
  else
    update private.network_customer_transfers set status='declined',responded_at=now() where id=v_case.id;
    v_status:='declined';
    v_event:=case when v_case.status='consented' then 'customer.network_transfer_consent_withdrawn' else 'customer.network_transfer_declined' end;
  end if;
  insert into public.audit_events(store_id,event_type,details)
  values(v_case.source_store_id,v_event,jsonb_build_object('transfer_id',v_case.id,'consent_version',p_version));
  return v_status;
end;
$$;
