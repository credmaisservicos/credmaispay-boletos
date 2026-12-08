-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid := current_setting('qa.delivery.store_a')::uuid;
  v_admin uuid := current_setting('qa.delivery.user_a')::uuid;
  v_staff uuid := gen_random_uuid();
  v_other uuid; v_ids uuid[]; v_foreign uuid; v_bad text[];
begin
  select id into v_other from public.stores where id <> v_store limit 1;
  insert into auth.users(id, email) values (v_staff, v_staff || '@example.invalid');
  insert into public.user_memberships(user_id, store_id, role, staff_profile, staff_permissions)
    values (v_staff, v_store, 'store_staff', 'vendedor', '{"clientes_ler":true,"clientes_editar":false}');
  with i as (insert into public.store_incomplete_customers(store_id, name, created_by)
    select v_store, 'Pessoa ' || n, v_admin from generate_series(1, 3) n returning id) select array_agg(id) into v_ids from i;
  insert into public.store_incomplete_customers(store_id, name, created_by) values (v_other, 'Outra loja', v_admin) returning id into v_foreign;

  perform set_config('request.headers', jsonb_build_object('x-active-store', v_store)::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  begin
    perform public.complete_store_incomplete_customer(v_ids[1], '52998224725', '11987654321');
    raise exception 'staff without edit permission completed a customer';
  exception when insufficient_privilege then null;
  end;
  delete from public.store_incomplete_customers;
  if found then raise exception 'staff without edit permission removed a row'; end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if (select count(*) from public.store_incomplete_customers) <> 3 then raise exception 'wrong rows for the store'; end if;
  begin
    perform public.complete_store_incomplete_customer(v_foreign, '52998224725', '11987654321');
    raise exception 'completed a customer of another store';
  exception when no_data_found then null;
  end;
  foreach v_bad slice 1 in array array[['11111111111', '11987654321'], ['', '11987654321'], ['52998224725', ''], ['52998224725', '123']] loop
    begin
      perform public.complete_store_incomplete_customer(v_ids[1], v_bad[1], v_bad[2]);
      raise exception 'accepted invalid data %', v_bad;
    exception when invalid_parameter_value then null;
    end;
  end loop;
  if public.complete_store_incomplete_customer(v_ids[1], '529.982.247-25', '(11) 98765-4321') <> 'customer'
    or public.complete_store_incomplete_customer(v_ids[2], '00.000.000/0001-91', '') <> 'company' then raise exception 'wrong kind'; end if;
  begin
    perform public.complete_store_incomplete_customer(v_ids[3], '52998224725', '11987654321');
    raise exception 'duplicated CPF accepted';
  exception when unique_violation then null;
  end;
  if (select array_agg(id) from public.store_incomplete_customers) is distinct from array[v_ids[3]]
    or not exists (select 1 from public.customers where store_id = v_store and cpf = '52998224725' and phone = '11987654321')
    or not exists (select 1 from public.store_company_contacts where store_id = v_store and cnpj = '00000000000191' and phone is null) then
    raise exception 'completed rows are wrong';
  end if;
  delete from public.store_incomplete_customers where id = v_ids[3];
  if not found then raise exception 'administrator could not remove the row'; end if;
  reset role;
  if not exists (select 1 from public.store_incomplete_customers where id = v_foreign) then raise exception 'another store lost its row'; end if;
end
$$;
