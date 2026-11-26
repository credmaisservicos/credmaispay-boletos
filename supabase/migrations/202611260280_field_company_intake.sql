-- Keep the same active-agent and partner-store checks while exposing the buyer mode.
create or replace function public.field_store_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (select private.current_field_agent()) is null then
    raise exception 'field agent required' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('slug', s.slug, 'name', s.name, 'city', s.city, 'state', s.state, 'segment', s.segment)
      order by s.name)
    from public.stores s where s.active and s.slug is not null
  ), '[]'::jsonb);
end;
$$;

-- The bearer token discloses the document checklist mode, with no buyer identifiers.
set local lock_timeout = '5s';
create index pre_applications_upload_session_idx on public.pre_applications (upload_session_id)
  where upload_session_id is not null;

create or replace function public.upload_session_info(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_session public.upload_sessions;
begin
  if p_token is null or length(p_token) not between 40 and 60 then return null; end if;
  select * into v_session from public.upload_sessions
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and expires_at > now();
  if not found then return null; end if;
  return jsonb_build_object(
    'session_id', v_session.id, 'store_id', v_session.store_id, 'expires_at', v_session.expires_at,
    'created_at', v_session.created_at,
    'store_name', (select name from public.stores where id = v_session.store_id),
    'company', (select p.buyer_company is not null from public.pre_applications p where p.upload_session_id = v_session.id
      and p.store_id = v_session.store_id order by p.created_at desc, p.id desc limit 1),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('slot', f.slot, 'created_at', f.created_at) order by f.created_at)
      from public.upload_session_files f where f.session_id = v_session.id
    ), '[]'::jsonb)
  );
end;
$$;

create function public.field_opportunity_submit(p_id uuid, p_cpf text, p_consent boolean, p_hash text, p_buyer_company jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_row public.field_opportunities;
  v_result jsonb;
begin
  select * into v_row from public.field_opportunities where id = p_id for update;
  if not found or not private.field_module_access(v_row.team_id, v_row.owner_id)
    or v_row.owner_id is distinct from (select private.current_field_agent()) then
    raise exception 'opportunity owner required' using errcode = '42501';
  end if;
  if v_row.pre_application_id is not null then return jsonb_build_object('error', 'already_sent'); end if;
  v_result := public.submit_field_pre_application(v_row.store_slug,
    jsonb_build_object('full_name', v_row.full_name, 'phone', v_row.phone, 'product', v_row.interest,
      'cpf', p_cpf, 'consent', p_consent)
    || case when p_buyer_company is null then '{}'::jsonb else jsonb_build_object('buyer_company', p_buyer_company) end,
    p_hash);
  if v_result->>'id' is not null then
    update public.field_opportunities set pre_application_id = (v_result->>'id')::uuid, updated_at = now() where id = p_id;
  end if;
  return v_result;
end;
$$;
revoke all on function public.field_opportunity_submit(uuid, text, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function public.field_opportunity_submit(uuid, text, boolean, text, jsonb) to authenticated, postgres;

create or replace function public.field_opportunity_submit(p_id uuid, p_cpf text, p_consent boolean, p_hash text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.field_opportunity_submit(p_id, p_cpf, p_consent, p_hash, null::jsonb);
$$;

-- One representative can buy personally or represent multiple companies at the same store.
create or replace function private.applications_set_field_agent()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.field_agent_id is null then
    select p.field_agent_id into new.field_agent_id
    from public.pre_applications p
    join public.customers c on c.id = new.customer_id
    where p.store_id = new.store_id and p.cpf = c.cpf and p.field_agent_id is not null
      and (p.buyer_company->>'cnpj') is not distinct from (new.buyer_company->>'cnpj')
      and p.status <> 'discarded' and p.created_at > now() - interval '30 days'
    order by p.created_at desc, p.id desc limit 1;
  end if;
  return new;
end;
$$;

create or replace function private.field_opportunity_link_application()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_pre uuid;
begin
  if new.field_agent_id is null then return new; end if;
  select p.id into v_pre
  from public.pre_applications p
  join public.customers c on c.id = new.customer_id
  where p.store_id = new.store_id and p.cpf = c.cpf and p.field_agent_id = new.field_agent_id
    and (p.buyer_company->>'cnpj') is not distinct from (new.buyer_company->>'cnpj')
    and p.status <> 'discarded' and p.created_at > now() - interval '30 days'
  order by p.created_at desc, p.id desc limit 1;
  insert into public.field_opportunity_applications(application_id, opportunity_id)
    select new.id, o.id from public.field_opportunities o where o.pre_application_id = v_pre;
  update public.field_opportunities set application_id = new.id, updated_at = now()
    where pre_application_id = v_pre and application_id is null;
  return new;
end;
$$;

create or replace function public.field_forms_page(p_limit integer default 25)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 500);
begin
  if not exists (select 1 from public.field_agents where user_id = (select private.current_field_agent())) then
    raise exception 'field agent required' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(q.f order by q.created_at desc, q.id desc) from (
    select p.created_at, p.id, jsonb_build_object(
      'id', p.id, 'created_at', p.created_at, 'name', p.full_name, 'store', st.name, 'agent', a.full_name,
      'buyer_name', p.buyer_company->>'legal_name', 'amount_cents', p.amount_cents, 'pre_status', p.status,
      'application_status', ap.status, 'sale_cents', sa.sale_amount_cents, 'sale_status', sa.status) as f
    from public.pre_applications p
    join public.stores st on st.id = p.store_id
    join public.field_agents a on a.user_id = p.field_agent_id
    left join lateral (
      select x.id, x.status from public.applications x join public.customers c on c.id = x.customer_id
      where x.field_agent_id = p.field_agent_id and x.store_id = p.store_id and c.cpf = p.cpf
        and (x.buyer_company->>'cnpj') is not distinct from (p.buyer_company->>'cnpj')
        and x.created_at >= p.created_at and private.field_native_module_access(null, x.id, x.field_agent_id)
      order by x.created_at, x.id limit 1) ap on true
    left join public.sales sa on sa.application_id = ap.id
    where private.field_native_module_access(p.id, null, p.field_agent_id)
    order by p.created_at desc, p.id desc
    limit v_limit + 1) q), '[]'::jsonb);
end;
$$;

notify pgrst, 'reload schema';
