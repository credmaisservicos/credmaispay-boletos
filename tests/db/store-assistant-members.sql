-- requires: store-delivery-isolation.sql

-- Any active member of the unit may ask the store assistant, even without the support permission; outsiders may not.
reset role;
do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_staff uuid:=gen_random_uuid();
  v_outsider uuid:=gen_random_uuid();
begin
  insert into auth.users(id,email) values(v_staff,v_staff||'@example.invalid'),(v_outsider,v_outsider||'@example.invalid');
  insert into public.user_memberships(user_id,store_id,role,staff_profile,staff_permissions)
    values(v_staff,v_store,'store_staff','vendedor','{"suporte_ler":false}');
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_staff,'role','authenticated')::text,true);
  set local role authenticated;
  if public.reserve_support_assistant() is not true then raise exception 'store member without support permission was refused'; end if;
  reset role;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_outsider,'role','authenticated')::text,true);
  set local role authenticated;
  begin
    perform public.reserve_support_assistant();
    raise exception 'a user outside the unit used the assistant';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;
