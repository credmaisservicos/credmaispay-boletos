CREATE OR REPLACE FUNCTION public.store_mark_repurchase_contacted(p_customer_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := private.store_repurchase_unit();
begin
  if not coalesce(private.store_can('clientes_editar'),false) or not exists (
    select 1 from public.store_repurchase_candidates() c
    join public.customers p on p.id=c.customer_id and p.store_id=v_store and p.archived_at is null
    where c.customer_id=p_customer_id
  ) then raise exception 'candidate unavailable' using errcode='42501'; end if;
  insert into private.store_repurchase_contacts(store_id,customer_id,contacted_by)
  values(v_store,p_customer_id,(select auth.uid())) on conflict(store_id,customer_id) do nothing;
  if found then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store,(select auth.uid()),'repurchase.contacted',jsonb_build_object('customer_id',p_customer_id));
  end if;
  return true;
end;
$$;
