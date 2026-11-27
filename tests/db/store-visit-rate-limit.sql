do $$
declare
  v_store_a uuid := gen_random_uuid();
  v_store_b uuid := gen_random_uuid();
  v_slug_a text := 'qa-visit-' || v_store_a;
  v_slug_b text := 'qa-visit-' || v_store_b;
  v_bucket text;
begin
  insert into public.stores(id, slug, name) values (v_store_a, v_slug_a, 'Visitas A'), (v_store_b, v_slug_b, 'Visitas B');
  perform set_config('request.headers', '{}', true);
  set local role anon;
  perform public.public_store_visit(v_slug_a, 'whatsapp');
  reset role;
  if exists (select 1 from public.store_page_visits where store_id = v_store_a) then
    raise exception 'unverified origin changed visit metrics';
  end if;

  perform set_config('request.headers', '{"cf-connecting-ip":"2001:db8::4"}', true);
  set local role anon;
  perform public.public_store_visit(v_slug_a, 'Instagram');
  perform public.public_store_visit(v_slug_a, 'campanha-interna');
  for i in 1..40 loop
    perform public.public_store_visit(v_slug_a, null);
  end loop;
  perform public.public_store_visit(v_slug_b, 'whatsapp');
  reset role;
  if (select sum(visits) from public.store_page_visits where store_id = v_store_a) is distinct from 30::bigint
    or exists (select 1 from public.store_page_visits where store_id = v_store_b) then
    raise exception 'visit cap per origin did not apply across stores';
  end if;
  foreach v_bucket in array array['instagram', 'outros', ''] loop
    if not exists (select 1 from public.store_page_visits where store_id = v_store_a and source = v_bucket) then
      raise exception 'missing expected channel bucket %', v_bucket;
    end if;
  end loop;
  if exists (select 1 from public.store_page_visits where store_id = v_store_a and source = 'campanha-interna') then
    raise exception 'the visit created a new analytics category';
  end if;

  perform set_config('request.headers', '{"cf-connecting-ip":"192.0.2.11"}', true);
  set local role anon;
  perform public.public_store_visit(v_slug_b, 'whatsapp');
  reset role;
  if (select sum(visits) from public.store_page_visits where store_id = v_store_b) is distinct from 1::bigint then
    raise exception 'another origin could not record a valid visit';
  end if;
end;
$$;
