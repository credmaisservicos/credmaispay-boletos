CREATE OR REPLACE FUNCTION public.list_store_api_changes(p_key_id uuid, p_resource text, p_since timestamp with time zone, p_limit integer, p_after_at timestamp with time zone, p_after_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid; v_scope text; v_until timestamptz:=now()-interval '60 seconds'; v_result jsonb;
begin
  v_scope:=case p_resource when 'vendas' then 'vendas:ler' when 'antecipacoes' then 'antecipacoes:ler' when 'produtos' then 'produtos:ler'
    when 'clientes' then 'clientes:ler' when 'parcelas' then 'parcelas:ler' end;
  if v_scope is null or p_since is null or not isfinite(p_since) or p_limit is null or p_limit not between 1 and 100
    or (p_after_at is null)<>(p_after_id is null) or (p_after_at is not null and (not isfinite(p_after_at) or p_after_at<p_since)) then
    raise exception 'invalid page' using errcode='22023';
  end if;
  v_store:=private.store_api_read_unit(p_key_id,v_scope);
  with items as materialized (
    (select coalesce(s.updated_at,s.created_at) as changed_at,s.id,jsonb_build_object('id',s.id,'status',s.status,'created_at',s.created_at,
      'updated_at',coalesce(s.updated_at,s.created_at),'sale_amount_cents',s.sale_amount_cents,'protocol',a.protocol) as item
      from public.sales s join public.applications a on a.store_id=s.store_id and a.id=s.application_id
      where p_resource='vendas' and s.store_id=v_store and coalesce(s.updated_at,s.created_at)>=p_since and coalesce(s.updated_at,s.created_at)<v_until
      and (p_after_at is null or (coalesce(s.updated_at,s.created_at),s.id)>(p_after_at,p_after_id))
      order by coalesce(s.updated_at,s.created_at),s.id limit (p_limit+1))
    union all
    (select coalesce(p.updated_at,p.created_at),p.id,jsonb_build_object('id',p.id,'sale_id',p.sale_id,'status',p.status,'created_at',p.created_at,
      'updated_at',coalesce(p.updated_at,p.created_at),'completed_at',p.completed_at,'amount_cents',p.amount_cents,'gross_cents',p.gross_cents,
      'commission_cents',p.commission_cents)
      from public.store_payouts p where p_resource='antecipacoes' and p.store_id=v_store and p.source='advance'
      and coalesce(p.updated_at,p.created_at)>=p_since and coalesce(p.updated_at,p.created_at)<v_until
      and (p_after_at is null or (coalesce(p.updated_at,p.created_at),p.id)>(p_after_at,p_after_id))
      order by coalesce(p.updated_at,p.created_at),p.id limit (p_limit+1))
    union all
    (select p.updated_at,p.id,jsonb_build_object('id',p.id,'name',p.name,'sku',p.sku,'brand',p.brand,'barcode',p.barcode,
      'price_cents',p.price_cents,'kind',p.kind,'stock_qty',case when p.track_stock then p.stock_qty end,'active',p.active,
      'created_at',p.created_at,'updated_at',p.updated_at)
      from public.store_products p where p_resource='produtos' and p.store_id=v_store and p.updated_at>=p_since and p.updated_at<v_until
      and (p_after_at is null or (p.updated_at,p.id)>(p_after_at,p_after_id))
      order by p.updated_at,p.id limit (p_limit+1))
    union all
    (select c.updated_at,c.id,jsonb_build_object('id',c.id,'cpf',c.cpf,'full_name',c.full_name,'phone',c.phone,
      'email',private.usable_customer_email(c.email),'archived',c.archived_at is not null,'created_at',c.created_at,'updated_at',c.updated_at)
      from public.customers c where p_resource='clientes' and c.store_id=v_store and c.updated_at>=p_since and c.updated_at<v_until
      and (p_after_at is null or (c.updated_at,c.id)>(p_after_at,p_after_id))
      order by c.updated_at,c.id limit (p_limit+1))
    union all
    (select coalesce(i.updated_at,i.created_at),i.id,jsonb_build_object('id',i.id,'sale_id',i.sale_id,'number',i.installment_number,
      'due_on',i.due_on,'amount_cents',i.amount_cents,'status',i.status,'paid_at',i.paid_at,
      'overdue',i.status not in ('paid','cancelled') and private.collection_effective_due_on(i.due_on)<(now() at time zone 'America/Sao_Paulo')::date,
      'boleto_url',i.boleto_url,'digitable_line',i.digitable_line,'created_at',i.created_at,'updated_at',coalesce(i.updated_at,i.created_at))
      from public.installments i where p_resource='parcelas' and i.store_id=v_store
      and coalesce(i.updated_at,i.created_at)>=p_since and coalesce(i.updated_at,i.created_at)<v_until
      and (p_after_at is null or (coalesce(i.updated_at,i.created_at),i.id)>(p_after_at,p_after_id))
      order by coalesce(i.updated_at,i.created_at),i.id limit (p_limit+1))
  ), page as materialized (
    select * from items order by changed_at,id limit p_limit
  )
  -- The cursor always points at the last item returned, so it can be stored and reused for the next synchronization.
  select jsonb_build_object('data',coalesce((select jsonb_agg(item order by changed_at,id) from page),'[]'::jsonb),
    'next_position',(select jsonb_build_object('id',id,'created_at',changed_at) from page order by changed_at desc,id desc limit 1),
    'has_more',(select count(*) from items)>p_limit)
    into v_result;
  return v_result;
end;
$$;
