-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid := current_setting('qa.delivery.store_a')::uuid;
  v_admin uuid := current_setting('qa.delivery.user_a')::uuid;
  v_staff uuid := gen_random_uuid();
  v_colleague uuid := gen_random_uuid();
  v_own_cnpj text := '00000000000191';
  v_colleague_cnpj text := '12345678000195';
  v_new_cnpj text := '12ABC34501DE35';
  v_rows jsonb;
  v_preview jsonb;
  v_result jsonb;
begin
  if not private.valid_cnpj(v_own_cnpj) or not private.valid_cnpj(v_colleague_cnpj) or not private.valid_cnpj(v_new_cnpj) then
    raise exception 'company contact fixture uses an invalid CNPJ';
  end if;

  insert into auth.users(id,email) values
    (v_staff,v_staff||'@example.invalid'), (v_colleague,v_colleague||'@example.invalid');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions) values
    (v_staff,v_store,'store_staff','vendedor','{"clientes_ler":true,"clientes_importar":true,"propostas_unidade":false}'),
    (v_colleague,v_store,'store_staff','vendedor','{"clientes_ler":true,"clientes_importar":true,"propostas_unidade":false}');
  update public.stores set staff_sees_own_only=true where id=v_store;
  insert into public.store_company_contacts(store_id,cnpj,name,created_by,updated_by) values
    (v_store,v_own_cnpj,'Empresa da vendedora',v_staff,v_staff),
    (v_store,v_colleague_cnpj,'Empresa da colega',v_colleague,v_colleague);

  v_rows:=jsonb_build_array(
    jsonb_build_object('line',2,'name','Empresa da vendedora atualizada','cnpj',v_own_cnpj,'phone','11987654321'),
    jsonb_build_object('line',3,'name','Empresa da colega','cnpj',v_colleague_cnpj,'phone','11912345678'),
    jsonb_build_object('line',4,'name','Nova empresa','cnpj',v_new_cnpj,'email','contato@example.invalid')
  );
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_staff,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;

  if (select count(*) from public.store_company_contacts)<>1
    or not exists(select 1 from public.store_company_contacts where cnpj=v_own_cnpj)
    or exists(select 1 from public.store_company_contacts where cnpj=v_colleague_cnpj) then
    raise exception 'own-only staff can see a colleague company contact';
  end if;
  begin
    perform public.preview_store_company_contact_import(v_rows,false);
    raise exception 'company import proceeded without a base declaration';
  exception when invalid_parameter_value then null;
  end;

  v_preview:=public.preview_store_company_contact_import(v_rows,true);
  if v_preview->>'rejected'<>'0'
    or v_preview->'rows'->0->>'action'<>'update'
    or v_preview->'rows'->1->>'action'<>'skip'
    or v_preview->'rows'->1->>'phone' is not null
    or v_preview->'rows'->2->>'action'<>'create' then
    raise exception 'company contact preview violated visibility or import rules: %',v_preview;
  end if;
  if exists(select 1 from public.store_company_contacts where cnpj=v_new_cnpj) then
    raise exception 'preview inserted a company contact';
  end if;

  v_result:=public.apply_store_company_contact_import(v_rows,true);
  if v_result is distinct from '{"total":3,"created":1,"updated":1,"skipped":1,"rejected":0}'::jsonb then
    raise exception 'company contact import result was unexpected: %',v_result;
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_admin,'role','authenticated','aal','aal2')::text,true);
  if not exists(select 1 from public.store_company_contacts where cnpj=v_own_cnpj and phone='11987654321' and name='Empresa da vendedora')
    or not exists(select 1 from public.store_company_contacts where cnpj=v_colleague_cnpj and phone is null and created_by=v_colleague)
    or not exists(select 1 from public.store_company_contacts where cnpj=v_new_cnpj and email='contato@example.invalid' and created_by=v_staff) then
    raise exception 'company contact import state unexpected: %',(
      select jsonb_agg(jsonb_build_object('cnpj',cnpj,'name',name,'phone',phone,'email',email,'created_by',created_by))
      from public.store_company_contacts where store_id=v_store);
  end if;
  reset role;

  if has_function_privilege('anon','public.preview_store_company_contact_import(jsonb,boolean)','EXECUTE')
    or has_table_privilege('authenticated','public.store_company_contacts','INSERT')
    or has_table_privilege('authenticated','public.store_company_contacts','UPDATE') then
    raise exception 'company contact writes are exposed outside the guarded import RPC';
  end if;
end;
$$;
