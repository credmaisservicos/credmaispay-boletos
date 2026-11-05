-- Open store signup from the public site ("Cadastre sua loja"): same review queue as the invite links,
-- without an invite. Limits: 3 per IP (hashed by the server) per day, 30 site signups per hour overall, and
-- no second pending/approved signup for the same CNPJ or CPF.

alter table public.store_signup_requests alter column invite_id drop not null;
alter table public.store_signup_requests
  add column origin text not null default 'link' check (origin in ('link', 'site')),
  add column ip_hash text check (ip_hash is null or ip_hash ~ '^[0-9a-f]{64}$'),
  add constraint store_signup_requests_origin_invite check ((origin = 'link') = (invite_id is not null));
create index store_signup_requests_site_idx on public.store_signup_requests (ip_hash, submitted_at) where origin = 'site';

create function public.submit_store_signup_public(p_data jsonb, p_ip_hash text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid; v_document text;
begin
  if coalesce(p_ip_hash, '') !~ '^[0-9a-f]{64}$' then raise exception 'invalid request' using errcode = '22023'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000
    or length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120
    or coalesce(p_data ->> 'responsible_email', '') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid data' using errcode = '22023';
  end if;
  -- Serialize concurrent site signups so the limits below hold.
  perform pg_advisory_xact_lock(hashtext('store_signup_site'));
  if (select count(*) from public.store_signup_requests
      where origin = 'site' and ip_hash = p_ip_hash and submitted_at > now() - interval '1 day') >= 3
    or (select count(*) from public.store_signup_requests
      where origin = 'site' and submitted_at > now() - interval '1 hour') >= 30 then
    raise exception 'too many signups' using errcode = '22023';
  end if;
  v_document := nullif(coalesce(nullif(p_data ->> 'cnpj', ''), nullif(p_data ->> 'owner_cpf', '')), '');
  if v_document is not null and exists (
      select 1 from public.store_signup_requests r
      where r.status in ('pending', 'approved')
        and coalesce(nullif(r.data ->> 'cnpj', ''), nullif(r.data ->> 'owner_cpf', '')) = v_document) then
    raise exception 'already submitted' using errcode = '22023';
  end if;
  insert into public.store_signup_requests (invite_id, data, origin, ip_hash) values (null, p_data, 'site', p_ip_hash) returning id into v_id;
  insert into public.audit_events (event_type, details)
  values ('store.signup_submitted', jsonb_build_object('request_id', v_id, 'name', p_data ->> 'name', 'origin', 'site'));
  perform private.notify_operator_admins(null, null, null, 'store.signup_submitted', '/operador/lojas/cadastros',
    jsonb_build_object('name', p_data ->> 'name', 'origin', 'site'));
  return v_id;
end; $$;

revoke all on function public.submit_store_signup_public(jsonb, text) from public;
grant execute on function public.submit_store_signup_public(jsonb, text) to anon, authenticated;
