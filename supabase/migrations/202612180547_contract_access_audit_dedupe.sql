-- Pages that wait for the customer's acceptance refresh every few seconds and re-read the contract.
-- Record one access per person and sale every 10 minutes instead of one row per refresh.
create or replace function public.audit_sale_contract_access(p_sale_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales;
begin
  if (select auth.uid()) is null then
    raise exception 'contract not found' using errcode = 'P0002';
  end if;
  if not (select private.is_operator()) and not coalesce((select private.store_can('documentos_ler')), false) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if not coalesce((select private.can_see_sale(p_sale_id)), false) then
    raise exception 'contract not found' using errcode = 'P0002';
  end if;
  select * into v_sale from public.sales where id = p_sale_id;
  if not found or not exists(select 1 from public.sale_contracts c where c.sale_id = p_sale_id) then
    raise exception 'contract not found' using errcode = 'P0002';
  end if;
  if exists(select 1 from public.audit_events e
    where e.application_id = v_sale.application_id and e.created_at > now() - interval '10 minutes'
      and e.event_type = 'contract.accessed' and e.actor_id = (select auth.uid())
      and e.details->>'sale_id' = v_sale.id::text) then
    return;
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'contract.accessed', jsonb_build_object('sale_id', v_sale.id));
end; $$;
