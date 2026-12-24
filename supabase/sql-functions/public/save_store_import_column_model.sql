CREATE OR REPLACE FUNCTION public.save_store_import_column_model(p_kind text, p_name text, p_columns jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_store uuid:=(select private.current_store_id()); v_actor uuid:=(select auth.uid()); v_id uuid; v_name text:=trim(p_name);
  v_allowed text[]; v_keys integer; v_targets integer;
begin
  if p_kind is null or p_kind not in('customers','products') then raise exception 'invalid import kind' using errcode='22023'; end if;
  if v_actor is null or v_store is null or not private.store_can(case when p_kind='customers' then 'clientes_importar' else 'produtos_importar' end) then
    raise exception 'import model access required' using errcode='42501';
  end if;
  if v_name is null or length(v_name) not between 2 and 60 or v_name ~ '[[:cntrl:]]'
    or jsonb_typeof(p_columns) is distinct from 'object' or octet_length(p_columns::text)>12000 then
    raise exception 'invalid import model' using errcode='22023';
  end if;
  v_allowed:=case when p_kind='customers' then array['cpf','full_name','phone','email','birth_date','postal_code','address_line',
      'address_number','address_complement','neighborhood','city','state','occupation','monthly_income_cents','person_type','cnpj','observation']
    else array['name','brand','sku','barcode','description','price_cents','cost_cents'] end;
  select count(*), count(distinct c.value) filter(where c.value<>'' ) into v_keys,v_targets from jsonb_each_text(p_columns) c;
  if v_keys not between 1 and 64 or v_targets=0
    or exists(select 1 from jsonb_each(p_columns) c where c.key !~ '^[a-z0-9]{1,80}$' or jsonb_typeof(c.value)<>'string')
    or exists(select 1 from jsonb_each_text(p_columns) c where c.value<>'' and not (c.value=any(v_allowed)))
    or v_targets<>(select count(*) from jsonb_each_text(p_columns) c where c.value<>'') then
    raise exception 'invalid import columns' using errcode='22023';
  end if;
  insert into public.import_column_models(store_id,kind,name,columns,created_by,updated_by)
  values(v_store,p_kind,v_name,p_columns,v_actor,v_actor)
  on conflict(store_id,kind,lower(name)) do update set name=excluded.name,columns=excluded.columns,updated_by=v_actor,updated_at=now()
  returning id into v_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'import.column_model_saved',jsonb_build_object('model_id',v_id,'kind',p_kind,'mapped_fields',v_targets));
  return v_id;
end;
$_$;
