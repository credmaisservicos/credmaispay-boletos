do $$ begin
  if not exists (
    select 1 from storage.buckets
    where id = 'sale-contracts' and public is false
      and allowed_mime_types @> array['application/pdf']
  ) then
    raise exception 'accepted contract bucket must remain private and PDF-only';
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sale_contracts'::regclass
      and conname = 'sale_contracts_pdf_evidence_pair'
  ) then
    raise exception 'accepted PDF hash, path and channel must be stored together';
  end if;

  if has_function_privilege('anon', 'public.portal_accept_contract(text,text,text)', 'execute')
    or has_function_privilege('authenticated', 'public.portal_accept_contract(text,text,text)', 'execute')
    or has_function_privilege('anon', 'public.portal_accept_contract(text,text,text,boolean)', 'execute')
    or has_function_privilege('authenticated', 'public.portal_accept_contract(text,text,text,boolean)', 'execute') then
    raise exception 'legacy portal acceptance RPC remains executable';
  end if;
  if has_function_privilege('anon', 'public.portal_accept_contract_with_evidence(text,text,text,boolean,timestamp with time zone,text,text,text,text)', 'execute')
    or has_function_privilege('authenticated', 'public.portal_accept_contract_with_evidence(text,text,text,boolean,timestamp with time zone,text,text,text,text)', 'execute')
    or not has_function_privilege('service_role', 'public.portal_accept_contract_with_evidence(text,text,text,boolean,timestamp with time zone,text,text,text,text)', 'execute') then
    raise exception 'portal PDF evidence RPC has incorrect privileges';
  end if;
  if has_function_privilege('anon', 'public.customer_accept_contract_with_evidence(text,uuid,text,text,text,text,boolean,timestamp with time zone,text,text)', 'execute')
    or has_function_privilege('authenticated', 'public.customer_accept_contract_with_evidence(text,uuid,text,text,text,text,boolean,timestamp with time zone,text,text)', 'execute')
    or not has_function_privilege('service_role', 'public.customer_accept_contract_with_evidence(text,uuid,text,text,text,text,boolean,timestamp with time zone,text,text)', 'execute') then
    raise exception 'customer PDF evidence RPC has incorrect privileges';
  end if;
  if has_function_privilege('authenticated', 'public.store_counter_accept_contract(uuid,text,text)', 'execute')
    or has_function_privilege('authenticated', 'public.store_counter_accept_contract(uuid,text,text,boolean)', 'execute') then
    raise exception 'legacy counter acceptance RPC remains executable';
  end if;
  if has_function_privilege('anon', 'public.store_counter_accept_contract_with_evidence(uuid,text,text,boolean,timestamp with time zone,text,text,text,text)', 'execute')
    or not has_function_privilege('authenticated', 'public.store_counter_accept_contract_with_evidence(uuid,text,text,boolean,timestamp with time zone,text,text,text,text)', 'execute') then
    raise exception 'counter PDF evidence RPC has incorrect privileges';
  end if;
  if public.store_counter_accept_contract_with_evidence(null, 'Cliente QA', 'hash', false, null, null, null, null, null) <> 'consent_required' then
    raise exception 'counter acceptance did not require explicit consent';
  end if;
end $$;
select 'QA_CONTRACT_CONSENT: legacy RPCs revoked; evidence routes scoped to server or authenticated store';
