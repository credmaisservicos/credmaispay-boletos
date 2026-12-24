CREATE OR REPLACE FUNCTION public.propose_store_terms_publication(p_version text, p_effective_on date, p_documents jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_id uuid; v_documents jsonb; v_kinds text[];
begin
  perform private.require_store_terms_administrator();
  if p_version is null or p_version !~ '^[0-9]{1,6}\.[0-9]{1,6}(\.[0-9]{1,6})?$'
    or jsonb_typeof(p_documents) is distinct from 'array' then
    raise exception 'invalid terms package' using errcode='22023';
  end if;
  if jsonb_array_length(p_documents)<>12 or pg_column_size(p_documents)>220000
    or exists(select 1 from jsonb_array_elements(p_documents) d where jsonb_typeof(d) is distinct from 'object'
      or jsonb_typeof(d->'kind') is distinct from 'string' or jsonb_typeof(d->'title') is distinct from 'string'
      or jsonb_typeof(d->'body') is distinct from 'string' or length(btrim(d->>'title')) not between 1 and 250
      or length(btrim(d->>'body')) not between 1 and 36000) then
    raise exception 'invalid terms package' using errcode='22023';
  end if;
  select array_agg(d->>'kind' order by (d->>'kind') collate "C"),
    jsonb_agg(jsonb_build_object('kind',d->>'kind','title',d->>'title','body',d->>'body') order by (d->>'kind') collate "C")
  into v_kinds,v_documents from jsonb_array_elements(p_documents) d;
  if v_kinds is distinct from array['adesao_unidade','antecipacao','aviso_alteracao','b2b','condicoes_comerciais',
       'conferencia_fraude','credenciamento','dados_pessoais','encerramento','plataforma_api','responsabilidade_acesso','texto_tela_aceite'] then
    raise exception 'incomplete terms package' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('store_terms_publication',0));
  perform private.check_store_terms_effective_on(p_effective_on);
  if exists(select 1 from public.store_terms_documents where version=p_version) then
    raise exception 'version already published' using errcode='23505';
  end if;
  insert into public.store_terms_publications(version,effective_on,documents,proposed_by)
  values(p_version,p_effective_on,v_documents,(select auth.uid())) returning id into v_id;
  return v_id;
end;
$_$;
