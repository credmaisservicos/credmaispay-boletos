-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_owner uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_other_store uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_other uuid:=current_setting('qa.delivery.user_b')::uuid;
  v_importer uuid:=gen_random_uuid();
  v_clerk uuid:=gen_random_uuid();
  v_job uuid;
  v_rows jsonb:='[{"name":"Produto com margem ajustada","ncm":"90031100","unit":"UN","quantity":"1","unit_cost":"10","item":1}]'::jsonb;
begin
  v_rows:=jsonb_build_array((v_rows->0)||jsonb_build_object('key_hash',repeat('a',64)));
  insert into auth.users(id,email) values(v_importer,v_importer||'@example.test'),(v_clerk,v_clerk||'@example.test');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions) values
    (v_importer,v_store,'store_staff','gerente','{"produtos_importar":true}'),
    (v_clerk,v_store,'store_staff','gerente','{"produtos_importar":false}');

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  if public.get_store_nfe_margin_default() is not null then raise exception 'an unconfigured unit has a fabricated default'; end if;
  begin
    perform public.set_store_nfe_margin_default(v_other_store,2530);
    raise exception 'the setting accepted another unit from the form';
  exception when insufficient_privilege then null; end;
  begin
    perform public.set_store_nfe_margin_default(v_store,10000);
    raise exception 'the setting accepted an invalid margin';
  exception when invalid_parameter_value then null; end;
  if not public.set_store_nfe_margin_default(v_store,2530) then raise exception 'valid setting did not save'; end if;
  if public.get_store_nfe_margin_default() is distinct from 2530 then raise exception 'saved setting could not be read'; end if;
  if not public.set_store_nfe_margin_default(v_store,2530) then raise exception 'valid setting did not replay'; end if;
  begin
    perform public.preview_store_nfe_import(v_rows,null,false);
    raise exception 'preview silently adopted the default without explicit input';
  exception when invalid_parameter_value then null; end;
  v_job:=public.preview_store_nfe_import(v_rows,1250,false);
  if (select nfe_margin_bps from public.import_jobs where id=v_job) is distinct from 1250
    or public.get_store_nfe_margin_default() is distinct from 2530 then raise exception 'a batch override changed the default'; end if;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_importer,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  if public.get_store_nfe_margin_default() is distinct from 2530 then raise exception 'the authorized importer could not read the suggestion'; end if;
  begin
    perform public.set_store_nfe_margin_default(v_store,null);
    raise exception 'import-only staff could clear the default';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_clerk,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.get_store_nfe_margin_default();
    raise exception 'staff without import rights could consult the default';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_other,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other_store)::text,true);
  set local role authenticated;
  if public.get_store_nfe_margin_default() is not null then raise exception 'margin leaked between units'; end if;
  if not public.set_store_nfe_margin_default(v_other_store,0) then raise exception 'zero margin could not be saved'; end if;
  if public.get_store_nfe_margin_default() is distinct from 0 then raise exception 'zero margin was treated as unset'; end if;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  if public.get_store_nfe_margin_default() is distinct from 2530 then raise exception 'another unit changed the default'; end if;
  if not public.set_store_nfe_margin_default(v_store,null) then raise exception 'removing the default failed'; end if;
  if public.get_store_nfe_margin_default() is not null then raise exception 'cleared default remains visible'; end if;
  reset role;

  if has_function_privilege('anon','public.get_store_nfe_margin_default()','EXECUTE')
    or has_function_privilege('anon','public.set_store_nfe_margin_default(uuid,integer)','EXECUTE')
    or has_table_privilege('authenticated','private.store_nfe_margin_defaults','SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'anonymous or direct settings access was granted';
  end if;
  if (select count(*) from public.audit_events where store_id=v_store and actor_id=v_owner and event_type='import.nfe_default_margin_changed')<>2
    or not exists(select 1 from public.audit_events where store_id=v_store and event_type='import.nfe_default_margin_changed'
      and details='{"previous_margin_bps":null,"margin_bps":2530}'::jsonb)
    or not exists(select 1 from public.audit_events where store_id=v_store and event_type='import.nfe_default_margin_changed'
      and details='{"previous_margin_bps":2530,"margin_bps":null}'::jsonb) then
    raise exception 'the default changes were not audited once with their old and new values';
  end if;
end;
$$;
