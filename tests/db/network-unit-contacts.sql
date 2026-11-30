-- The network administration edits the contacts of its own branches only, with audit; outsiders are refused.
reset role;
do $$
declare
  v_admin uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_root uuid := gen_random_uuid();
  v_branch uuid := gen_random_uuid();
  v_foreign uuid := gen_random_uuid();
  v_now bigint := floor(extract(epoch from now()));
begin
  insert into auth.users(id, email) values (v_admin, v_admin || '@example.invalid'), (v_other, v_other || '@example.invalid');
  insert into public.stores(id, name, slug) values (v_root, 'Ótica QA Matriz', 'otica-qa-matriz-' || v_root), (v_foreign, 'Outra QA', 'outra-qa-' || v_foreign);
  insert into public.stores(id, name, slug, parent_store_id) values (v_branch, 'Ótica QA Filial', 'otica-qa-filial-' || v_branch, v_root);
  insert into public.user_memberships(user_id, store_id, role) values (v_admin, v_root, 'store_admin'), (v_other, v_foreign, 'store_admin');
  insert into private.store_network_admins(store_id, user_id) values (v_root, v_admin);
  insert into auth.mfa_factors(id, user_id, status, factor_type, created_at, updated_at) values (gen_random_uuid(), v_admin, 'verified', 'totp', now(), now());

  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2',
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp', 'timestamp', v_now)))::text, true);
  set local role authenticated;
  if (select count(*) from public.network_unit_contacts()) <> 2 then raise exception 'network contacts did not list the two units'; end if;
  perform public.update_network_unit_contacts(v_branch, '(11) 3333-4444', 'Filial@Exemplo.com.br', '(11) 98888-7777');
  begin
    perform public.update_network_unit_contacts(v_foreign, '', '', '');
    raise exception 'a unit outside the network was edited';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.update_network_unit_contacts(v_branch, '', 'not-an-email', '');
    raise exception 'an invalid e-mail was saved';
  exception when invalid_parameter_value then null;
  end;
  reset role;
  if (select row(phone, email, whatsapp)::text from public.stores where id = v_branch) <> row('(11) 3333-4444', 'filial@exemplo.com.br', '11988887777')::text then
    raise exception 'branch contacts were not saved';
  end if;
  if not exists (select 1 from public.audit_events where store_id = v_branch and actor_id = v_admin and event_type = 'store.contacts_updated_by_network') then
    raise exception 'branch contact change was not audited';
  end if;
end $$;
