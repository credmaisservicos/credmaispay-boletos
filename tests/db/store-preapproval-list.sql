-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid := current_setting('qa.delivery.store_a')::uuid;
  v_admin uuid := current_setting('qa.delivery.user_a')::uuid;
  v_staff uuid := gen_random_uuid(); v_blocked uuid := gen_random_uuid();
  v_other uuid; v_seen text[];
begin
  select id into v_other from public.stores where id <> v_store limit 1;
  insert into auth.users(id, email) values (v_staff, v_staff || '@example.invalid'), (v_blocked, v_blocked || '@example.invalid');
  insert into public.user_memberships(user_id, store_id, role, staff_profile, staff_permissions) values
    (v_staff, v_store, 'store_staff', 'vendedor', '{"clientes_ler":true,"propostas_unidade":false}'),
    (v_blocked, v_store, 'store_staff', 'vendedor', '{"clientes_ler":false}');
  update public.stores set staff_sees_own_only = true where id = v_store;
  insert into public.customers(store_id, created_by, cpf, full_name, phone) values
    (v_store, v_admin, '52998224725', 'QA Oferta maior', ''), (v_store, v_staff, '11144477735', 'QA Oferta menor', '11987654321'),
    (v_store, v_admin, '39053344705', 'QA Vencida', ''), (v_other, v_admin, '52998224725', 'QA Outra loja', '');
  insert into public.cpf_preapprovals(cpf, amount_cents, valid_until) values
    ('52998224725', 150000, current_date + 30), ('11144477735', 50000, current_date + 30), ('39053344705', 90000, current_date - 5);

  perform set_config('request.headers', jsonb_build_object('x-active-store', v_store)::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  select array_agg(l.full_name) into v_seen from public.store_preapproval_list() l where l.full_name like 'QA %';
  if v_seen is distinct from array['QA Oferta maior', 'QA Oferta menor'] then raise exception 'wrong offers: %', v_seen; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select array_agg(l.full_name) into v_seen from public.store_preapproval_list() l;
  if v_seen is distinct from array['QA Oferta menor'] then raise exception 'own-only staff saw other offers: %', v_seen; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_blocked, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  begin
    perform public.store_preapproval_list();
    raise exception 'staff without customer access read the offers';
  exception when insufficient_privilege then null;
  end;
  reset role;
end
$$;
