alter table public.customer_registrations
  add column cpf text check (cpf ~ '^[0-9]{11}$'),
  add constraint customer_registrations_document_type check (cpf is null or cnpj is null);
alter table private.customer_registration_challenges
  add column cpf text check (cpf ~ '^[0-9]{11}$');

-- The original RPC stays available to older builds during rollout and rollback.
create function public.start_customer_registration_with_document(p_id uuid, p_slug text, p_email text, p_full_name text, p_phone text, p_cnpj text, p_code_hash text, p_cpf text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_result text;
begin
  if p_full_name is not null then
    if (p_cpf is null) = (p_cnpj is null) then return 'invalid_document'; end if;
    if p_cpf is not null and (p_cpf !~ '^[0-9]{11}$' or not private.valid_cpf(p_cpf)) then return 'invalid_cpf'; end if;
    if p_cnpj is not null and (p_cnpj !~ '^[0-9A-Z]{12}[0-9]{2}$' or not private.valid_cnpj(p_cnpj)) then return 'invalid_cnpj'; end if;
  end if;
  v_result := public.start_customer_registration(p_id, p_slug, p_email, p_full_name, p_phone, p_cnpj, p_code_hash);
  if v_result = 'send' and p_full_name is not null and p_cpf is not null then
    update private.customer_registration_challenges set cpf = p_cpf where id = p_id;
  end if;
  return v_result;
end $$;

revoke all on function public.start_customer_registration_with_document(uuid,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.start_customer_registration_with_document(uuid,text,text,text,text,text,text,text) to service_role;

create or replace function public.confirm_customer_registration(p_id uuid, p_code_hash text, p_session_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_challenge private.customer_registration_challenges; v_registration uuid; v_store uuid;
begin
  select * into v_challenge from private.customer_registration_challenges where id = p_id for update;
  if not found or v_challenge.expires_at <= now() or v_challenge.session_hash is not null then return 'expired'; end if;
  if v_challenge.attempts >= 5 then return 'locked'; end if;
  if v_challenge.code_hash is null or v_challenge.code_hash is distinct from p_code_hash then
    update private.customer_registration_challenges set attempts = attempts + 1 where id = p_id;
    return 'wrong_code';
  end if;
  if p_session_hash is null or p_session_hash !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  v_registration := v_challenge.registration_id;
  if v_registration is null then
    select id into v_store from public.stores where id = v_challenge.store_id and active for share;
    if v_store is null or private.store_is_blocked(v_store) then return 'invalid_store'; end if;
    insert into public.customer_registrations (store_id, email, full_name, phone, cnpj, cpf)
      values (v_store, v_challenge.email, v_challenge.full_name, v_challenge.phone, v_challenge.cnpj, v_challenge.cpf)
      on conflict (store_id, email) do nothing returning id into v_registration;
    if v_registration is null then
      select id into v_registration from public.customer_registrations where store_id = v_store and email = v_challenge.email;
    end if;
  end if;
  if v_challenge.cpf is not null then
    update public.customer_registrations set cpf = v_challenge.cpf where id = v_registration and cpf is null and cnpj is null;
  end if;
  update private.customer_registration_challenges set registration_id = v_registration, session_hash = p_session_hash,
    code_hash = null, full_name = null, phone = null, cnpj = null, cpf = null, expires_at = now() + interval '30 days' where id = p_id;
  return 'ok';
end $$;
