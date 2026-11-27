do $$
declare v_release uuid := gen_random_uuid(); v_identity jsonb; v_cnpj text := '12ABC34501DE35';
begin
  update public.platform_settings set beneficiary_legal_name = 'Credora QA', beneficiary_cnpj = v_cnpj,
    support_phone = '11999990000', support_email = 'sac@example.invalid' where singleton;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
  v_identity := public.collection_notice_identity();
  if v_identity->>'creditor' is not null or v_identity->>'cnpj' is not null
    or v_identity->>'support_email' is distinct from 'sac@example.invalid' then
    raise exception 'unapproved beneficiary became a creditor or SAC was discarded';
  end if;
  reset role;

  -- Seed the already-published fixture and its evidence without exercising the statement that installs live offers.
  insert into public.store_terms_publications(id, version, effective_on, documents, proposed_by, published_by, published_at)
    values(v_release,'999001.1',current_date-1,'{}',gen_random_uuid(),gen_random_uuid(),now());
  insert into private.store_terms_release_clearances(publication_id,creditor_cnpj) values(v_release,v_cnpj);
  insert into private.store_access_terms_identity(publication_id,creditor_name,support_email)
    values(v_release,'Credora QA','sac@example.invalid');
  set local role service_role;
  v_identity := public.collection_notice_identity();
  if v_identity->>'creditor' is distinct from 'Credora QA' or v_identity->>'cnpj' is distinct from v_cnpj then
    raise exception 'approved creditor identity was not projected';
  end if;
  reset role;
  update public.platform_settings set beneficiary_legal_name = 'Outra razão QA' where singleton;
  set local role service_role;
  if public.collection_notice_identity()->>'creditor' is not null then
    raise exception 'editing the configured name bypassed the approved identity';
  end if;
  reset role;
end;
$$;
