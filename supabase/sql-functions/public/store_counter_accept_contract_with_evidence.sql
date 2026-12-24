CREATE OR REPLACE FUNCTION public.store_counter_accept_contract_with_evidence(p_sale_id uuid, p_full_name text, p_sha256 text, p_accepted boolean, p_accepted_at timestamp with time zone, p_pdf_sha256 text, p_pdf_path text, p_ip text, p_user_agent text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_store uuid := (select private.current_store_id()); v_sale public.sales; v_contract public.sale_contracts; v_customer text;
begin
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if p_pdf_sha256 is null or p_pdf_sha256 !~ '^[0-9a-f]{64}$' or p_pdf_path is null or p_pdf_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' or split_part(p_pdf_path, '/', 1) <> p_sale_id::text or p_accepted_at is null or p_accepted_at not between now() - interval '5 minutes' and now() + interval '10 seconds' then return 'invalid_evidence'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'sale-contracts' and name = p_pdf_path and user_metadata->>'sha256' = p_pdf_sha256) then return 'invalid_evidence'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not (select private.store_can('propostas_aceite')) then raise exception 'sales capability required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id and store_id = v_store;
  if not found then return 'not_found'; end if;
  if not (select private.store_sees_all()) and not exists (
    select 1 from public.applications a where a.id = v_sale.application_id and a.created_by = (select auth.uid())
  ) then return 'not_found'; end if;
  if not exists (select 1 from public.customer_verifications v where v.application_id = v_sale.application_id and v.verified_at > now() - interval '24 hours') then return 'not_verified'; end if;
  select * into v_contract from public.sale_contracts where sale_id = p_sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select coalesce(v_sale.buyer_company->>'representative_name', c.full_name) into v_customer from public.applications a join public.customers c on c.id = a.customer_id where a.id = v_sale.application_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) is distinct from lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then return 'name_mismatch'; end if;
  update public.sale_contracts set status = 'accepted', accepted_at = p_accepted_at,
    accepted_name = left(trim(p_full_name), 180), accepted_ip = left(trim(coalesce(p_ip, '')), 100),
    accepted_user_agent = left('balcao da loja · ' || coalesce(p_user_agent, ''), 400),
    accepted_sha256 = v_contract.body_sha256, accepted_pdf_sha256 = p_pdf_sha256, accepted_pdf_path = p_pdf_path, accepted_channel = 'counter_verified'
    where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_store, v_sale.application_id, (select auth.uid()), 'contract.accepted',
      jsonb_build_object('sale_id', p_sale_id, 'version', v_contract.template_version,
        'sha256', v_contract.body_sha256, 'pdf_sha256', p_pdf_sha256, 'ip', left(trim(coalesce(p_ip, '')), 100), 'channel', 'counter_verified'));
  return 'accepted';
end;
$_$;
