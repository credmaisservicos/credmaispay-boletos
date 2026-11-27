do $$
declare
  v_optical text := 'qa-sim-otica-'||gen_random_uuid()::text;
  v_tires text := 'qa-sim-pneus-'||gen_random_uuid()::text;
  v_inactive text := 'qa-sim-inactive-'||gen_random_uuid()::text;
begin
  update public.platform_settings set max_installments=19,max_installments_by_segment='{"otica":5,"pneus":8}' where singleton;
  insert into public.stores(name,slug,segment,active) values
    ('Ótica QA',v_optical,'otica',true),('Pneus QA',v_tires,'pneus',true),('Inativa QA',v_inactive,'otica',false);
  set local role anon;
  if public.public_store_page(v_optical)->>'max_installments' is distinct from '5'
    or public.public_store_page(v_tires)->>'max_installments' is distinct from '8'
    or public.public_store_page(v_inactive) is not null
    or public.public_simulation_rates()->>'max_installments' is distinct from '19' then
    raise exception 'public limits differ from configured store and platform rules';
  end if;
end $$;
