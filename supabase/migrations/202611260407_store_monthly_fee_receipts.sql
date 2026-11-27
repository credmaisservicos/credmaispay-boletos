create function public.store_monthly_fee_receipt(p_fee_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_receipt jsonb;
begin
  if v_store is null or v_actor is null or not (select private.store_can('mensalidade_ler')) then
    raise exception 'monthly fee receipt access denied' using errcode='42501';
  end if;
  select jsonb_build_object('fee_id',f.id,'store_name',s.name,'amount_cents',f.amount_cents,
    'reference_month',f.reference_month,'due_on',f.due_on,'paid_at',f.paid_at,
    'paid_on',(f.paid_at at time zone 'America/Sao_Paulo')::date,'paid_method',f.paid_method)
  into v_receipt from public.store_fees f join public.stores s on s.id=f.store_id
  where f.id=p_fee_id and f.store_id=v_store and f.kind='monthly' and f.status='paid' and f.paid_at is not null;
  if v_receipt is null then return null; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'fee.receipt_accessed',jsonb_build_object('fee_id',p_fee_id));
  return v_receipt;
end;
$$;

revoke all on function public.store_monthly_fee_receipt(uuid) from public,anon,authenticated,service_role;
grant execute on function public.store_monthly_fee_receipt(uuid) to authenticated;
notify pgrst,'reload schema';
