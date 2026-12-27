do $$
declare
  first_user uuid:=gen_random_uuid();
  second_user uuid:=gen_random_uuid();
  store_user uuid:=gen_random_uuid();
  store_id uuid:=gen_random_uuid();
  preset uuid;
  duplicate_id uuid;
begin
  insert into auth.users(id,email) values
    (first_user,first_user||'@example.invalid'),
    (second_user,second_user||'@example.invalid'),
    (store_user,store_user||'@example.invalid');
  insert into public.stores(id,name,slug) values(store_id,'Report preset QA','preset-qa-'||store_id);
  insert into public.user_memberships(user_id,role,operator_role,store_id) values
    (first_user,'operator','analyst',null),
    (second_user,'operator','finance',null),
    (store_user,'store_admin',null,store_id);

  perform set_config('request.jwt.claims',jsonb_build_object('sub',first_user,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  preset:=public.manage_report_preset('save',null,'Vendas do mês','{"base":"vendas","c":["id"]}'::jsonb);
  if not exists(select from public.operator_report_presets where id=preset and user_id=first_user and title='Vendas do mês') then
    raise exception 'operator could not save own report preset';
  end if;
  duplicate_id:=public.manage_report_preset('duplicate',preset,'Cópia',null);
  if not exists(select from public.operator_report_presets where id=duplicate_id and user_id=first_user and definition='{"base":"vendas","c":["id"]}'::jsonb) then
    raise exception 'operator preset duplicate did not keep its definition';
  end if;
  if public.manage_report_preset('rename',preset,'Renomeado',null)<>preset then
    raise exception 'rename returned a different preset id';
  end if;
  if not exists(select from public.operator_report_presets where id=preset and title='Renomeado') then
    raise exception 'operator could not rename own report preset';
  end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',second_user,'role','authenticated','aal','aal2')::text,true);
  begin
    perform public.manage_report_preset('delete',preset,null,null);
    raise exception 'operator deleted another operator preset';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',store_user,'role','authenticated','aal','aal2')::text,true);
  begin
    perform public.manage_report_preset('save',null,'Não autorizado','{"base":"vendas"}'::jsonb);
    raise exception 'store member created an operator preset';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',first_user,'role','authenticated','aal','aal2')::text,true);
  if public.manage_report_preset('delete',preset,null,null)<>preset then
    raise exception 'delete returned a different preset id';
  end if;
  perform public.manage_report_preset('delete',duplicate_id,null,null);
  if exists(select from public.operator_report_presets where user_id=first_user) then
    raise exception 'report presets remain after owner deletion';
  end if;
  reset role;
end
$$;
