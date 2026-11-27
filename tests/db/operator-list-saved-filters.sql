do $$
declare
  first_user uuid:=gen_random_uuid();
  second_user uuid:=gen_random_uuid();
  shop_user uuid:=gen_random_uuid();
  shop uuid:=gen_random_uuid();
  preset uuid;
  spec record;
begin
  insert into auth.users (id,email) values
    (first_user,first_user||'@example.invalid'), (second_user,second_user||'@example.invalid'), (shop_user,shop_user||'@example.invalid');
  insert into public.stores(id,name,slug) values(shop,'Loja QA','filter-qa-'||shop);
  insert into public.user_memberships(user_id,role,operator_role,store_id) values
    (first_user,'operator','analyst',null), (second_user,'operator','finance',null), (shop_user,'store_admin',null,shop);

  perform set_config('request.jwt.claims',jsonb_build_object('sub',first_user,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  for spec in select * from (values
    ('cobrancas','filtro=sem-boleto&dia=2026-11-27'),
    ('vencidas','faixa=8-30&loja='||shop),
    ('lojas','filtro=incompleto&ordem=atraso')
  ) as seeds(page,query) loop
    insert into public.operator_saved_filters(user_id,page,name,query)
    values(first_user,spec.page,left(encode(extensions.digest(spec.query,'sha256'),'hex'),40),spec.query);
  end loop;
  select id into strict preset from public.operator_saved_filters where user_id=first_user and page='vencidas';

  for spec in select * from (values
    ('cobrancas','filtro=pagas&q=123.456.789-01'),
    ('cobrancas','dia=2026-02-31'),
    ('vencidas','faixa=8-30&ref=sealed-value'),
    ('vencidas','faixa=8-30&faixa=mais-30'),
    ('lojas','ordem=atraso&loja='||shop)
  ) as invalid(page,query) loop
    begin
      insert into public.operator_saved_filters(user_id,page,name,query)
      values(first_user,spec.page,left(encode(extensions.digest(spec.query,'sha256'),'hex'),40),spec.query);
      raise exception 'saved invalid query in %',spec.page;
    exception when check_violation or datetime_field_overflow then null; end;
  end loop;
  begin
    insert into public.operator_saved_filters(user_id,page,name,query)
    values(first_user,'lojas','123.456.789-01','filtro=vencido');
    raise exception 'saved arbitrary name';
  exception when check_violation then null; end;

  -- Existing filters keep their original behavior.
  insert into public.operator_saved_filters(user_id,page,name,query) values(first_user,'fila','QA fila','q=referencia-antiga');

  perform set_config('request.jwt.claims',jsonb_build_object('sub',second_user,'role','authenticated','aal','aal2')::text,true);
  if exists(select from public.operator_saved_filters where user_id=first_user) then raise exception 'read another operator preset'; end if;
  delete from public.operator_saved_filters where id=preset;
  if found then raise exception 'deleted another operator preset'; end if;
  begin
    insert into public.operator_saved_filters(user_id,page,name,query)
    values(first_user,'lojas',left(encode(extensions.digest('ordem=vendido','sha256'),'hex'),40),'ordem=vendido');
    raise exception 'created a preset for another operator';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',shop_user,'role','authenticated','aal','aal2')::text,true);
  begin
    insert into public.operator_saved_filters(user_id,page,name,query)
    values(shop_user,'vencidas',left(encode(extensions.digest('faixa=ate-7','sha256'),'hex'),40),'faixa=ate-7');
    raise exception 'store role created an operator preset';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',first_user,'role','authenticated','aal','aal2')::text,true);
  delete from public.operator_saved_filters where id=preset;
  if not found then raise exception 'operator cannot delete own preset'; end if;
  reset role;
end
$$;
