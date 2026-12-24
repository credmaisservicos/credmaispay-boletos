CREATE OR REPLACE FUNCTION public.store_customer_transfer_options(p_customer_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_matrix uuid:=(select private.customer_transfer_matrix()); v_source uuid:=(select private.current_store_id());
  v_customer public.customers; v_latest jsonb; v_branches jsonb;
begin
  if v_matrix is null then return null; end if;
  select * into v_customer from public.customers where id=p_customer_id and store_id=v_source;
  if not found then return null; end if;
  select jsonb_build_object('id',t.id,'destination_name',concat_ws(' · ',s.name,nullif(s.neighborhood,'')),
    'status',t.status,'requested_at',t.requested_at,'consented_at',t.consented_at,'completed_at',t.completed_at,
    'duplicate', coalesce(t.status='consented' and s.active and s.parent_store_id=v_matrix
      and exists(select 1 from public.customers d where d.store_id=s.id and d.cpf=v_customer.cpf),false),
    'available',coalesce(s.active and s.parent_store_id=v_matrix,false)) into v_latest
  from private.network_customer_transfers t join public.stores s on s.id=t.destination_store_id
  where t.source_customer_id=p_customer_id and t.matrix_id=v_matrix and t.source_store_id=v_source
  order by (t.status in ('awaiting_consent','consented')) desc,t.requested_at desc,t.id limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',concat_ws(' · ',s.name,nullif(s.neighborhood,''))) order by s.name,s.id),'[]'::jsonb)
  into v_branches from public.stores s where s.parent_store_id=v_matrix and s.active and s.id<>v_source;
  return jsonb_build_object('latest',v_latest,'branches',v_branches,'source_available',
    v_customer.archived_at is null and v_customer.full_name<>'Titular anonimizado');
end;
$$;
