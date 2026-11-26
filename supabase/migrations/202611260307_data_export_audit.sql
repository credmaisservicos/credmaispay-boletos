create function private.recent_mfa(p_seconds integer default 300)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select auth.jwt()->>'aal'),'')='aal2'
    and exists(select 1 from auth.mfa_factors f where f.user_id=(select auth.uid()) and f.status='verified')
    and exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof((select auth.jwt()->'amr'))='array'
        then (select auth.jwt()->'amr') else '[]'::jsonb end) entry
      where entry->>'method' in ('otp','totp','phone','mfa/totp','mfa/phone')
        and case when jsonb_typeof(entry->'timestamp')='number' and entry->>'timestamp' ~ '^[0-9]{1,12}$'
          then (entry->>'timestamp')::bigint between floor(extract(epoch from now()))-p_seconds and floor(extract(epoch from now()))
          else false end
    );
$$;
revoke all on function private.recent_mfa(integer) from public,anon,authenticated,service_role;

create function public.record_data_export(p_scope text,p_filters text[],p_row_count integer,
  p_full_document boolean default false,p_operator_store uuid default null,p_period jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=(select auth.uid());
  v_store uuid;
  v_allowed boolean;
  v_filters text[];
  v_period jsonb;
begin
  if p_row_count is null or p_row_count<0 or coalesce(cardinality(p_filters),0)>100 then
    raise exception 'invalid export metadata' using errcode='22023';
  end if;
  v_allowed:=case p_scope
    when 'loja/clientes' then (select private.store_can('clientes_exportar')) and (select private.store_can('clientes_ler'))
    when 'loja/solicitacoes' then (select private.store_can('propostas_exportar'))
    when 'loja/vendas-pagas' then (select private.store_can('financeiro_exportar')) and (select private.store_can('propostas_ler'))
    when 'loja/caixa' then (select private.store_can('financeiro_exportar')) and (select private.store_can('caixa_ler'))
    when 'loja/repasses' then (select private.store_can('financeiro_exportar')) and (select private.store_can('repasses_ler'))
    when 'loja/repasses/ofx' then (select private.store_can('financeiro_exportar')) and (select private.store_can('repasses_ler'))
    when 'loja/recebiveis' then (select private.store_can('financeiro_exportar')) and (select private.store_can('financeiro_ler'))
    when 'operador/vencidas' then (select private.operator_can('finance'))
    when 'operador/solicitacoes' then (select private.operator_can('credit'))
    when 'operador/clientes' then (select private.operator_can('admin'))
    when 'operador/pre-aprovados/campanha' then (select private.operator_can('credit'))
    else case
      when p_scope in ('operador/auditoria','operador/conciliacao','operador/fechamento','operador/lojas','operador/painel','operador/repasses','operador/relatorios','operador/relatorios/montar','operador/vendas')
        then (select private.is_operator())
      when p_scope in ('operador/modulos/custos','operador/modulos/funil') then (select private.operator_can('finance'))
      when p_scope='operador/modulos/prospeccao' then (select private.operator_can('admin'))
      when p_scope in ('loja/modulos/orcamentos','loja/modulos/interesses','loja/modulos/pos-venda','loja/modulos/agenda','loja/modulos/funil')
        then (select private.store_can('vender'))
      when p_scope in ('rua/modulos/oportunidades','rua/modulos/metas') then (select private.mfa_satisfied())
        and exists(select 1 from public.user_memberships m where m.user_id=v_actor and m.role='field_agent' and m.active)
      else false
    end
  end;
  if coalesce(p_scope,'') like 'loja/%' then v_store:=(select private.current_store_id()); end if;
  if v_actor is null or not coalesce(v_allowed,false) or (p_scope like 'loja/%' and v_store is null) then
    raise exception 'export access required' using errcode='42501';
  end if;
  if p_full_document is true then
    if p_scope not in ('loja/clientes','loja/solicitacoes','operador/clientes','operador/solicitacoes','operador/vencidas',
      'operador/pre-aprovados/campanha','operador/relatorios/montar') or not (select private.recent_mfa(300)) then
      raise exception 'recent second factor required' using errcode='28000';
    end if;
  end if;
  if p_scope like 'operador/%' and p_operator_store is not null then
    select id into v_store from public.stores where id=p_operator_store;
  end if;
  select coalesce(array_agg(distinct key order by key),'{}') into v_filters from unnest(p_filters) as key
  where key=any(array['filtro','grupo','situacao','tipo','loja','de','ate','dia','mes','meses','periodo','inicio','fim','status',
    'q','ref','referencia','pessoa','cpf','cep','bairro','valor','etiqueta','quem','ids','metodo','telefone','foco','modulo',
    'o_q','o_filtro','o_de','o_ate','i_q','i_filtro','i_de','i_ate','vendedor','responsavel','dias','aba','base','c']);
  select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into v_period
  from jsonb_each_text(case when jsonb_typeof(p_period)='object' then p_period else '{}'::jsonb end)
  where key in ('de','ate','dia','mes','o_de','o_ate','i_de','i_ate') and value ~ '^[0-9]{4}-[0-9]{2}(-[0-9]{2})?$';
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'data.exported',jsonb_build_object('scope',p_scope,'filters',v_filters,'row_count',p_row_count,
    'period',v_period,'full_document',coalesce(p_full_document,false)));
  return true;
end;
$$;
revoke all on function public.record_data_export(text,text[],integer,boolean,uuid,jsonb) from public,anon,service_role;
grant execute on function public.record_data_export(text,text[],integer,boolean,uuid,jsonb) to authenticated;
