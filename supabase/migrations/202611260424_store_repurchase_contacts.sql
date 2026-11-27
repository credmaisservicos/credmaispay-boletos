create table private.store_repurchase_contacts (
  store_id uuid not null,
  customer_id uuid not null,
  contacted_at timestamptz not null default now(),
  contacted_by uuid references auth.users(id) on delete set null,
  primary key(store_id,customer_id),
  foreign key(customer_id,store_id) references public.customers(id,store_id) on delete cascade
);
alter table private.store_repurchase_contacts enable row level security;
revoke all on private.store_repurchase_contacts from public,anon,authenticated,service_role;
create policy store_repurchase_contacts_scoped_read on private.store_repurchase_contacts for select to authenticated
  using (store_id=(select private.current_store_id()) and (select private.store_can('clientes_ler')) and private.crm_can_customer(customer_id));

create function private.store_repurchase_unit()
returns uuid language plpgsql stable security definer set search_path='' as $$
declare v_store uuid := private.store_module_access('clientes_ler');
begin
  if not exists(select 1 from public.stores where id=v_store and active) or public.store_billing_block(v_store) then
    raise exception 'store access required' using errcode='42501';
  end if;
  return v_store;
end;
$$;
revoke all on function private.store_repurchase_unit() from public,anon,authenticated,service_role;

create function public.store_repurchase_list()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid := private.store_repurchase_unit();
begin
  return coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('contacted_at',r.contacted_at)
    order by c.paid::numeric/c.total desc,c.last_sale_at desc,c.customer_id)
    from public.store_repurchase_candidates() c
    join public.customers p on p.id=c.customer_id and p.store_id=v_store and p.archived_at is null
    left join private.store_repurchase_contacts r on r.store_id=v_store and r.customer_id=c.customer_id),'[]'::jsonb);
end;
$$;
revoke all on function public.store_repurchase_list() from public,anon;
grant execute on function public.store_repurchase_list() to authenticated;

create function public.store_mark_repurchase_contacted(p_customer_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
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
revoke all on function public.store_mark_repurchase_contacted(uuid) from public,anon;
grant execute on function public.store_mark_repurchase_contacted(uuid) to authenticated;

alter function public.record_data_export(text,text[],integer,boolean,uuid,jsonb) rename to record_data_export_before_repurchase;
alter function public.record_data_export_before_repurchase(text,text[],integer,boolean,uuid,jsonb) set schema private;
revoke all on function private.record_data_export_before_repurchase(text,text[],integer,boolean,uuid,jsonb) from public,anon,authenticated,service_role;

create function public.record_data_export(p_scope text,p_filters text[],p_row_count integer,
  p_full_document boolean default false,p_operator_store uuid default null,p_period jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_store uuid; v_filters text[];
begin
  if p_scope='loja/recompra' then
    v_store:=private.store_repurchase_unit();
    if not coalesce(private.store_can('clientes_exportar'),false) or p_full_document is distinct from false then
      raise exception 'export access required' using errcode='42501';
    end if;
    if p_row_count is null or p_row_count not between 0 and 300 or coalesce(cardinality(p_filters),0)>100 then
      raise exception 'invalid export metadata' using errcode='22023';
    end if;
    select coalesce(array_agg(distinct f order by f),'{}') into v_filters from unnest(p_filters) f
    where f in('q','filtro','ordem','contato');
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store,(select auth.uid()),'data.exported',jsonb_build_object('scope',p_scope,'filters',v_filters,
      'row_count',p_row_count,'period','{}'::jsonb,'full_document',false));
    return true;
  end if;
  return private.record_data_export_before_repurchase(p_scope,p_filters,p_row_count,p_full_document,p_operator_store,p_period);
end;
$$;
revoke all on function public.record_data_export(text,text[],integer,boolean,uuid,jsonb) from public,anon,service_role;
grant execute on function public.record_data_export(text,text[],integer,boolean,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
