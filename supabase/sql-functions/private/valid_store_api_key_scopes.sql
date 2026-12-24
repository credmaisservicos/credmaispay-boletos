CREATE OR REPLACE FUNCTION private.valid_store_api_key_scopes(p_scopes text[]) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select case when array_ndims(p_scopes)=1 and cardinality(p_scopes) between 1 and 8 then
    array_position(p_scopes,null) is null
    and p_scopes <@ array['clientes:ler','clientes:gravar','produtos:ler','produtos:gravar',
      'solicitacoes:ler','vendas:ler','antecipacoes:ler','parcelas:ler'] else false end
$$;
