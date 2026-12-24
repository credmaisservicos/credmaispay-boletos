CREATE OR REPLACE FUNCTION private.staff_can(p_role text, p_profile text, p_permissions jsonb, p_own_only boolean, p_capability text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case p_role when 'store_admin' then true when 'store_staff' then coalesce(
    (p_permissions ->> p_capability)::boolean,
    case p_capability
      when 'vender' then d.sell when 'financeiro' then d.finance when 'vendas_sensiveis' then d.sensitive
      when 'clientes' then d.customers when 'consultas' then d.bureau when 'produtos' then d.products
      when 'propostas_ler' then d.sell when 'propostas_criar' then d.sell when 'propostas_complementar' then d.sell
      when 'propostas_aceite' then d.sell when 'propostas_exportar' then d.sell when 'documentos_ler' then d.sell
      when 'propostas_unidade' then not p_own_only
      when 'agenda_ler' then d.sell when 'agenda_editar' then d.sell
      when 'pos_venda_ler' then d.sell when 'pos_venda_editar' then d.sell
      when 'vendas_concluir' then d.sell and d.sensitive when 'vendas_cancelar' then d.sensitive
      when 'clientes_editar' then d.sell and d.customers when 'clientes_importar' then d.sell and d.customers
      when 'clientes_exportar' then d.sell and d.customers and d.finance
      when 'caixa_ler' then d.finance when 'caixa_lancar' then d.sell when 'repasses_ler' then d.finance
      when 'mensalidade_ler' then d.finance when 'mensalidade_pagar' then d.finance
      when 'financeiro_ler' then d.finance when 'financeiro_exportar' then d.finance
      when 'estoque_ler' then d.sell and d.products when 'estoque_movimentar' then d.sell and d.products
      when 'etiquetas_gerar' then d.products
      when 'consultas_ler' then d.sell or d.finance when 'consultas_fazer' then d.sell and d.bureau
      when 'consultas_recarregar' then d.finance and d.bureau
      when 'clientes_ler' then true when 'produtos_ler' then true
      when 'suporte_ler' then true when 'suporte_editar' then true
      else false end, false) else false end
  from (select coalesce(p_profile, 'gerente') as profile) p
  cross join lateral (select
    coalesce((p_permissions ->> 'vender')::boolean, p.profile in ('gerente', 'vendedor')) as sell,
    coalesce((p_permissions ->> 'financeiro')::boolean, p.profile in ('gerente', 'caixa')) as finance,
    coalesce((p_permissions ->> 'vendas_sensiveis')::boolean, p.profile in ('gerente', 'vendedor', 'caixa')) as sensitive,
    coalesce((p_permissions ->> 'clientes')::boolean, p.profile in ('gerente', 'vendedor', 'caixa')) as customers,
    coalesce((p_permissions ->> 'consultas')::boolean, p.profile in ('gerente', 'vendedor', 'caixa')) as bureau,
    coalesce((p_permissions ->> 'produtos')::boolean, p.profile in ('gerente', 'vendedor', 'caixa')) as products
  ) d
$$;
