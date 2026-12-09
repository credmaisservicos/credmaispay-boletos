-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid := current_setting('qa.delivery.store_a')::uuid;
  v_admin uuid := current_setting('qa.delivery.user_a')::uuid;
  v_staff uuid := gen_random_uuid(); v_other uuid; v_seen text[];
begin
  select id into v_other from public.stores where id <> v_store limit 1;
  insert into auth.users(id, email) values (v_staff, v_staff || '@example.invalid');
  insert into public.user_memberships(user_id, store_id, role, staff_profile, staff_permissions)
    values (v_staff, v_store, 'store_staff', 'vendedor', '{"clientes_ler":true,"propostas_unidade":false}');
  update public.stores set staff_sees_own_only = true where id = v_store;
  insert into public.store_company_contacts(store_id, cnpj, name, created_by, updated_by, preapproval_cents, preapproval_valid_until) values
    (v_store, '00000000000191', 'QA Empresa maior', v_admin, v_admin, 150000, current_date + 30),
    (v_store, '12345678000195', 'QA Empresa da vendedora', v_staff, v_staff, 50000, current_date + 30),
    (v_store, '12ABC34501DE35', 'QA Empresa vencida', v_admin, v_admin, 90000, current_date - 1),
    (v_other, '00000000000191', 'QA Outra loja', v_admin, v_admin, 150000, current_date + 30);
  begin
    insert into public.store_company_contacts(store_id, cnpj, name, created_by, updated_by, preapproval_cents) values (v_store, '11222333000181', 'QA Sem validade', v_admin, v_admin, 1000);
    raise exception 'offer without validity accepted';
  exception when check_violation then null;
  end;
  perform set_config('request.headers', jsonb_build_object('x-active-store', v_store)::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  select array_agg(l.name) into v_seen from public.store_company_preapproval_list() l;
  if v_seen is distinct from array['QA Empresa maior', 'QA Empresa da vendedora'] then raise exception 'wrong companies: %', v_seen; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select array_agg(l.name) into v_seen from public.store_company_preapproval_list() l;
  if v_seen is distinct from array['QA Empresa da vendedora'] then raise exception 'own-only staff saw other companies: %', v_seen; end if;
  reset role;
end
$$;
