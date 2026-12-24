CREATE OR REPLACE FUNCTION private.valid_staff_permissions(p_permissions jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $_$
  select coalesce(jsonb_typeof(p_permissions)='object'
    and p_permissions-array[
      'vender','financeiro','vendas_sensiveis','consultas','clientes','produtos',
      'propostas_ler','propostas_unidade','propostas_criar','propostas_complementar',
      'propostas_atribuir','propostas_aceite','propostas_exportar','vendas_concluir','vendas_cancelar',
      'clientes_ler','documentos_ler','clientes_editar','clientes_importar','clientes_exportar',
      'caixa_ler','caixa_lancar','repasses_ler','mensalidade_ler','mensalidade_pagar',
      'financeiro_ler','financeiro_exportar','produtos_ler','produtos_editar','produtos_importar',
      'estoque_ler','estoque_movimentar','etiquetas_gerar','agenda_ler','agenda_editar','pos_venda_ler',
      'pos_venda_editar','suporte_ler','suporte_editar','consultas_ler','consultas_fazer','consultas_recarregar'
    ]='{}'::jsonb and not jsonb_path_exists(p_permissions,'$.* ? (@.type() != "boolean")'),false)
$_$;
