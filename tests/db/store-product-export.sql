-- requires: store-modules.sql
do $$
declare
  v_a uuid := current_setting('qa.sm.store_a')::uuid;
  v_b uuid := current_setting('qa.sm.store_b')::uuid;
  v_owner uuid := current_setting('qa.sm.user_a')::uuid;
  v_other uuid := current_setting('qa.sm.user_b')::uuid;
  v_staff uuid := current_setting('qa.sm.cashier')::uuid;
begin
  insert into public.store_branch_access(user_id, store_id, role) values(v_owner, v_b, 'store_admin');
  update public.user_memberships set staff_permissions = '{"produtos_ler":false}' where user_id = v_staff;
  insert into public.store_products(store_id, name, price_cents, created_by)
  values (v_a, 'Pneu QA da matriz', 150001, v_owner), (v_b, 'Óculos QA da filial', 300001, v_other);

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', jsonb_build_object('x-active-store', v_a)::text, true);
  set local role authenticated;
  if (select count(*) from public.store_products where store_id in (v_a, v_b)) <> 1
    or exists(select 1 from public.store_products where store_id = v_b) then
    raise exception 'matrix catalog leaked the branch rows through RLS';
  end if;
  if not public.record_data_export('loja/produtos', array['q'], 1, false, v_b, '{"de":"2026-11-27"}')
    or not public.record_data_export('loja/solicitacoes', array[]::text[], 0) then
    raise exception 'catalog auditing or prior scope delegation failed';
  end if;
  begin perform public.record_data_export('loja/produtos', array[]::text[], 20001);
    raise exception 'catalog audit accepted an oversized export'; exception when invalid_parameter_value then null; end;
  begin perform public.record_data_export('loja/produtos', array[]::text[], 1, true);
    raise exception 'catalog audit accepted a full document flag'; exception when insufficient_privilege then null; end;

  perform set_config('request.headers', jsonb_build_object('x-active-store', v_b)::text, true);
  if (select count(*) from public.store_products where store_id in (v_a, v_b)) <> 1
    or exists(select 1 from public.store_products where store_id = v_a)
    or not public.record_data_export('loja/produtos', array[]::text[], 1) then
    raise exception 'branch selection did not bind both catalog and audit to the branch';
  end if;
  reset role;

  if (select count(*) from public.audit_events where actor_id = v_owner and event_type = 'data.exported'
      and details->>'scope' = 'loja/produtos') <> 2
    or not exists(select 1 from public.audit_events where actor_id = v_owner and store_id = v_a and event_type = 'data.exported'
      and details = '{"scope":"loja/produtos","filters":[],"row_count":1,"period":{},"full_document":false}')
    or not exists(select 1 from public.audit_events where actor_id = v_owner and store_id = v_b and event_type = 'data.exported'
      and details->>'scope' = 'loja/produtos') then
    raise exception 'audit trusted caller metadata or lost the active unit';
  end if;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_other, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', jsonb_build_object('x-active-store', v_a)::text, true);
  set local role authenticated;
  begin perform public.record_data_export('loja/produtos', array[]::text[], 1);
    raise exception 'an unauthorized unit accepted audit'; exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_staff, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if exists(select 1 from public.store_products where store_id = v_a) then raise exception 'catalog capability bypassed RLS'; end if;
  begin perform public.record_data_export('loja/produtos', array[]::text[], 1);
    raise exception 'staff without catalog read permission audited an export'; exception when insufficient_privilege then null; end;
  reset role;

  insert into public.store_fees(store_id, kind, reference_month, amount_cents, due_on, created_at)
  values(v_a, 'setup', '2000-01-01', 100, '2000-01-02', '2000-01-02T12:00:00Z');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  if not public.store_billing_block(v_a) then raise exception 'billing fixture is not blocked'; end if;
  begin perform public.record_data_export('loja/produtos', array[]::text[], 1);
    raise exception 'a billing-blocked store registered a catalog export'; exception when insufficient_privilege then null; end;
  reset role;
end;
$$;
