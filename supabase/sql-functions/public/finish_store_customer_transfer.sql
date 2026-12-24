CREATE OR REPLACE FUNCTION public.finish_store_customer_transfer(p_customer_id uuid, p_transfer_id uuid, p_action text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_matrix uuid:=(select private.customer_transfer_matrix()); v_source uuid:=(select private.current_store_id());
  v_case private.network_customer_transfers; v_customer public.customers; v_new uuid;
begin
  if v_matrix is null or p_action is null or p_action not in ('complete','cancel') then
    raise exception 'network customer transfer denied' using errcode='42501';
  end if;
  perform 1 from public.stores where id=v_matrix and active for share;
  if not found or v_matrix is distinct from (select private.customer_transfer_matrix()) then
    raise exception 'network customer transfer denied' using errcode='42501';
  end if;
  perform 1 from public.stores where id=v_source and parent_store_id=v_matrix and active for share;
  if not found then raise exception 'network customer transfer denied' using errcode='42501'; end if;
  select * into v_customer from public.customers where id=p_customer_id and store_id=v_source for update;
  if not found then raise exception 'network customer transfer denied' using errcode='42501'; end if;
  select * into v_case from private.network_customer_transfers where id=p_transfer_id and source_customer_id=p_customer_id
    and source_store_id=v_source and matrix_id=v_matrix for update;
  if not found then raise exception 'network customer transfer denied' using errcode='42501'; end if;
  if (v_case.status='completed' and p_action='complete') or (v_case.status='cancelled' and p_action='cancel') then return v_case.status; end if;
  if v_case.status not in ('awaiting_consent','consented') then return 'unavailable'; end if;
  if p_action='cancel' then
    update private.network_customer_transfers set status='cancelled' where id=v_case.id;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_source,(select auth.uid()),'customer.network_transfer_cancelled',jsonb_build_object('transfer_id',v_case.id));
    return 'cancelled';
  end if;
  if v_case.status<>'consented' then return 'requires_consent'; end if;
  if v_customer.archived_at is not null or v_customer.full_name='Titular anonimizado' then return 'unavailable'; end if;
  perform 1 from public.stores where active and parent_store_id=v_matrix and id=v_case.destination_store_id for share;
  if not found then return 'unavailable'; end if;
  if private.store_is_blocked(v_case.destination_store_id) then return 'unavailable'; end if;

  insert into public.customers(store_id,full_name,cpf,phone,email,created_by)
  values(v_case.destination_store_id,v_customer.full_name,v_customer.cpf,v_customer.phone,v_customer.email,(select auth.uid()))
  on conflict(store_id,cpf) do nothing returning id into v_new;
  if not found then return 'duplicate'; end if;
  update public.customers set archived_at=now() where id=v_customer.id;
  update private.network_customer_transfers set status='completed',destination_customer_id=v_new,completed_at=now() where id=v_case.id;
  insert into public.audit_events(store_id,actor_id,event_type,details) values
    (v_source,(select auth.uid()),'customer.network_transfer_completed',jsonb_build_object('transfer_id',v_case.id,
      'customer_id',v_customer.id,'destination_store_id',v_case.destination_store_id)),
    (v_case.destination_store_id,(select auth.uid()),'customer.network_transfer_received',jsonb_build_object('transfer_id',v_case.id,
      'customer_id',v_new,'source_store_id',v_source));
  return 'completed';
end;
$$;
