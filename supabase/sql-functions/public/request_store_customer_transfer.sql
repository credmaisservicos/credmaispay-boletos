CREATE OR REPLACE FUNCTION public.request_store_customer_transfer(p_customer_id uuid, p_destination_store_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_source uuid:=(select private.current_store_id()); v_matrix uuid:=(select private.customer_transfer_matrix());
  v_customer public.customers; v_previous private.network_customer_transfers; v_id uuid;
begin
  if v_matrix is null then raise exception 'network customer transfer denied' using errcode='42501'; end if;
  perform 1 from public.stores where id=v_matrix and active for share;
  if not found or v_matrix is distinct from (select private.customer_transfer_matrix()) then
    raise exception 'network customer transfer denied' using errcode='42501';
  end if;
  perform 1 from public.stores where id=v_source and parent_store_id=v_matrix and active for share;
  if not found then raise exception 'network customer transfer denied' using errcode='42501'; end if;
  perform 1 from public.stores where id=p_destination_store_id and id<>v_source and parent_store_id=v_matrix and active for share;
  if not found then raise exception 'network customer transfer denied' using errcode='42501'; end if;
  select * into v_customer from public.customers where id=p_customer_id and store_id=v_source and archived_at is null
    and full_name<>'Titular anonimizado' for update;
  if not found then raise exception 'network customer transfer denied' using errcode='42501'; end if;

  select * into v_previous from private.network_customer_transfers where source_customer_id=v_customer.id
    and status in ('awaiting_consent','consented') for update;
  if found then
    return case when v_previous.destination_store_id=p_destination_store_id and v_previous.matrix_id=v_matrix then 'requested' else 'pending' end;
  end if;
  insert into private.network_customer_transfers(matrix_id,source_store_id,destination_store_id,source_customer_id,requested_by)
  values(v_matrix,v_source,p_destination_store_id,v_customer.id,(select auth.uid())) returning id into v_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_source,(select auth.uid()),'customer.network_transfer_requested',
    jsonb_build_object('transfer_id',v_id,'customer_id',v_customer.id,'destination_store_id',p_destination_store_id));
  return 'requested';
end;
$$;
