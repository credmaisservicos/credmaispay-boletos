-- The store dashboard may change contacts without changing the registration.
insert into auth.users (id, email) values
  ('20000000-0000-4000-8000-000000000281', 'qa-profile-admin@example.invalid'),
  ('20000000-0000-4000-8000-000000000282', 'qa-profile-staff@example.invalid');
insert into public.stores (id, name, slug, legal_name, cnpj, address_line, logo_path) values
  ('20000000-0000-4000-8000-000000000283', 'Perfil QA', 'qa-profile-contacts', 'Perfil QA Ltda',
   '11222333000181', 'Rua Original', '20000000-0000-4000-8000-000000000283/logo-1234567890123.png'),
  ('20000000-0000-4000-8000-000000000284', 'Outra loja QA', 'qa-profile-other', null, null, null, null);
insert into public.user_memberships (user_id, role, store_id) values
  ('20000000-0000-4000-8000-000000000281', 'store_admin', '20000000-0000-4000-8000-000000000283'),
  ('20000000-0000-4000-8000-000000000282', 'store_staff', '20000000-0000-4000-8000-000000000283');

select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000281","role":"authenticated","aal":"aal2"}', true);
select set_config('request.headers', '{"x-active-store":"20000000-0000-4000-8000-000000000283"}', true);
set local role authenticated;
select public.update_store_billing_profile('Nome adulterado', '', '11900000001', 'TESTE@example.invalid',
  '', 'Rua Alterada', '', '', '', '', '', null);
do $$begin
  if not exists (select 1 from public.stores where id = '20000000-0000-4000-8000-000000000283'
    and legal_name = 'Perfil QA Ltda' and cnpj = '11222333000181' and address_line = 'Rua Original'
    and logo_path = '20000000-0000-4000-8000-000000000283/logo-1234567890123.png'
    and phone = '11900000001' and email = 'teste@example.invalid') then
    raise exception 'legacy RPC must update only the contact fields';
  end if;
  begin
    update public.stores set name = 'Nome adulterado' where id = '20000000-0000-4000-8000-000000000283';
    raise exception 'store role changed the registration directly';
  exception when insufficient_privilege then null;
  end;
end$$;
select public.update_store_contacts('11900000002', 'outro@example.invalid');
select public.set_store_whatsapp('11900000003');

select set_config('request.headers', '{"x-active-store":"20000000-0000-4000-8000-000000000284"}', true);
do $$begin
  begin
    perform public.update_store_contacts('000', null);
    raise exception 'store role edited an unauthorized unit';
  exception when insufficient_privilege then null;
  end;
end$$;
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000282","role":"authenticated"}', true);
select set_config('request.headers', '{"x-active-store":"20000000-0000-4000-8000-000000000283"}', true);
do $$begin
  begin
    perform public.update_store_contacts('000', null);
    raise exception 'store staff edited the contacts';
  exception when insufficient_privilege then null;
  end;
end$$;
reset role;
do $$begin
  if not exists (select 1 from public.stores where id = '20000000-0000-4000-8000-000000000283'
    and phone = '11900000002' and email = 'outro@example.invalid' and whatsapp = '11900000003') then
    raise exception 'authorized contacts were not saved';
  end if;
end$$;
