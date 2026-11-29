-- The public form route (service role) records the visit source and the preferred visit day; nobody else can.
do $$
declare v_store uuid := gen_random_uuid(); v_id uuid := gen_random_uuid(); v_row record;
begin
  insert into public.stores(id, slug, name) values (v_store, 'extras-' || v_store, 'Loja QA Extras');
  insert into public.pre_applications(id, store_id, full_name, cpf, phone, consent_at, status)
  values (v_id, v_store, 'Cliente QA Extras', '19000000091', '11999999999', now(), 'opened');

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
  perform public.set_pre_application_extras(v_id, 'Vitrine', '  Amanhã à tarde  ');
  reset role;
  select source, preferred_visit into v_row from public.pre_applications where id = v_id;
  if v_row.source is distinct from 'vitrine' or v_row.preferred_visit is distinct from 'Amanhã à tarde' then
    raise exception 'form extras were not saved: %', row_to_json(v_row);
  end if;

  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  set local role authenticated;
  begin
    perform public.set_pre_application_extras(v_id, 'outro', null);
    raise exception 'a browser session changed the form extras';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;
