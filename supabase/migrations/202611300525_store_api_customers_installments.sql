-- Integrations could not read back the unit's customers or follow installments, payments and late charges.
-- New scope parcelas:ler (a key may now hold all 8 scopes) and the paginated listing serves 'clientes' and 'parcelas'.
-- shortcut: pages follow created_at, so changes to old rows are found by re-reading from an older date; add an
-- updated_at cursor if integrations need incremental change feeds.
create or replace function private.valid_store_api_key_scopes(p_scopes text[])
returns boolean language sql immutable set search_path='' as $$
  select case when array_ndims(p_scopes)=1 and cardinality(p_scopes) between 1 and 8 then
    array_position(p_scopes,null) is null
    and p_scopes <@ array['clientes:ler','clientes:gravar','produtos:ler','produtos:gravar',
      'solicitacoes:ler','vendas:ler','antecipacoes:ler','parcelas:ler'] else false end
$$;

create or replace function public.list_store_api_resources(p_key_id uuid,p_resource text,p_since timestamptz,p_limit integer,
  p_before_at timestamptz,p_before_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_store uuid; v_scope text; v_result jsonb;
begin
  v_scope:=case p_resource when 'vendas' then 'vendas:ler' when 'antecipacoes' then 'antecipacoes:ler' when 'produtos' then 'produtos:ler'
    when 'clientes' then 'clientes:ler' when 'parcelas' then 'parcelas:ler' end;
  if v_scope is null or p_since is null or not isfinite(p_since) or p_limit is null or p_limit not between 1 and 100
    or (p_before_at is null)<>(p_before_id is null) or (p_before_at is not null and (not isfinite(p_before_at) or p_before_at<p_since)) then
    raise exception 'invalid page' using errcode='22023';
  end if;
  v_store:=private.store_api_read_unit(p_key_id,v_scope);
  with items as materialized (
    (select s.created_at,s.id,jsonb_build_object('id',s.id,'status',s.status,'created_at',s.created_at,
      'sale_amount_cents',s.sale_amount_cents,'protocol',a.protocol) as item
      from public.sales s join public.applications a on a.store_id=s.store_id and a.id=s.application_id
      where p_resource='vendas' and s.store_id=v_store and s.created_at>=p_since
      and (p_before_at is null or (s.created_at,s.id)<(p_before_at,p_before_id))
      order by s.created_at desc,s.id desc limit (p_limit+1))
    union all
    (select p.created_at,p.id,jsonb_build_object('id',p.id,'sale_id',p.sale_id,'status',p.status,'created_at',p.created_at,
      'completed_at',p.completed_at,'amount_cents',p.amount_cents,'gross_cents',p.gross_cents,'commission_cents',p.commission_cents)
      from public.store_payouts p where p_resource='antecipacoes' and p.store_id=v_store and p.source='advance' and p.created_at>=p_since
      and (p_before_at is null or (p.created_at,p.id)<(p_before_at,p_before_id))
      order by p.created_at desc,p.id desc limit (p_limit+1))
    union all
    (select p.created_at,p.id,jsonb_build_object('id',p.id,'name',p.name,'sku',p.sku,'brand',p.brand,'barcode',p.barcode,
      'price_cents',p.price_cents,'stock_qty',case when p.track_stock then p.stock_qty end,'active',p.active,
      'created_at',p.created_at,'updated_at',p.updated_at)
      from public.store_products p where p_resource='produtos' and p.store_id=v_store and p.created_at>=p_since
      and (p_before_at is null or (p.created_at,p.id)<(p_before_at,p_before_id))
      order by p.created_at desc,p.id desc limit (p_limit+1))
    union all
    (select c.created_at,c.id,jsonb_build_object('id',c.id,'cpf',c.cpf,'full_name',c.full_name,'phone',c.phone,
      'email',private.usable_customer_email(c.email),'created_at',c.created_at,'updated_at',c.updated_at)
      from public.customers c where p_resource='clientes' and c.store_id=v_store and c.archived_at is null and c.created_at>=p_since
      and (p_before_at is null or (c.created_at,c.id)<(p_before_at,p_before_id))
      order by c.created_at desc,c.id desc limit (p_limit+1))
    union all
    (select i.created_at,i.id,jsonb_build_object('id',i.id,'sale_id',i.sale_id,'number',i.installment_number,
      'due_on',i.due_on,'amount_cents',i.amount_cents,'status',i.status,'paid_at',i.paid_at,
      'overdue',i.status not in ('paid','cancelled') and i.due_on<(now() at time zone 'America/Sao_Paulo')::date,
      'boleto_url',i.boleto_url,'digitable_line',i.digitable_line,'created_at',i.created_at)
      from public.installments i
      where p_resource='parcelas' and i.store_id=v_store and i.created_at>=p_since
      and (p_before_at is null or (i.created_at,i.id)<(p_before_at,p_before_id))
      order by i.created_at desc,i.id desc limit (p_limit+1))
  ), page as materialized (
    select * from items order by created_at desc,id desc limit p_limit
  )
  select jsonb_build_object('data',coalesce((select jsonb_agg(item order by created_at desc,id desc) from page),'[]'::jsonb),
    'next_position',case when (select count(*) from items)>p_limit then
      (select jsonb_build_object('id',id,'created_at',created_at) from page order by created_at,id limit 1) end)
    into v_result;
  return v_result;
end;
$$;

notify pgrst,'reload schema';
