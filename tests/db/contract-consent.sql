do $$ begin
  if has_function_privilege('anon', 'public.portal_accept_contract(text,text,text)', 'execute') then
    raise exception 'legacy contract acceptance RPC remains executable';
  end if;
  if has_function_privilege('authenticated', 'public.portal_accept_contract(text,text,text)', 'execute') then
    raise exception 'legacy authenticated contract RPC remains executable';
  end if;
  if not has_function_privilege('anon', 'public.portal_accept_contract(text,text,text,boolean)', 'execute') then
    raise exception 'consent-aware contract RPC is not executable by the portal';
  end if;
  if not has_function_privilege('authenticated', 'public.portal_accept_contract(text,text,text,boolean)', 'execute') then
    raise exception 'consent-aware contract RPC is not executable by authenticated customers';
  end if;
  if public.portal_accept_contract(repeat('A', 43), 'Cliente QA', 'hash', false) <> 'consent_required' then
    raise exception 'contract acceptance did not require explicit consent';
  end if;
  if has_function_privilege('authenticated', 'public.store_counter_accept_contract(uuid,text,text)', 'execute') then
    raise exception 'legacy counter acceptance RPC remains executable';
  end if;
  if has_function_privilege('anon', 'public.store_counter_accept_contract(uuid,text,text,boolean)', 'execute') then
    raise exception 'anonymous role can call counter acceptance';
  end if;
  if not has_function_privilege('authenticated', 'public.store_counter_accept_contract(uuid,text,text,boolean)', 'execute') then
    raise exception 'consent-aware counter acceptance RPC is not executable by the store';
  end if;
  if public.store_counter_accept_contract(null, 'Cliente QA', 'hash', false) <> 'consent_required' then
    raise exception 'counter acceptance did not require explicit consent';
  end if;
end $$;
set local role anon;
do $$begin
  if public.portal_accept_contract(repeat('A', 43), 'Cliente QA', 'hash', false) <> 'consent_required' then
    raise exception 'anonymous portal role bypassed consent';
  end if;
end $$;
reset role;
select 'QA_CONTRACT_CONSENT: legacy RPCs revoked and explicit confirmation required';
