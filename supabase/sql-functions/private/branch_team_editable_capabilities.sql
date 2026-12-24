CREATE OR REPLACE FUNCTION private.branch_team_editable_capabilities() RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select array['propostas_atribuir','produtos_ler','estoque_ler','agenda_ler','agenda_editar','pos_venda_ler','suporte_ler','suporte_editar'];
$$;
