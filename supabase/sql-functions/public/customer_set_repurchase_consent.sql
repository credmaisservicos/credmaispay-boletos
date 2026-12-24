CREATE OR REPLACE FUNCTION public.customer_set_repurchase_consent(p_token text, p_store_id uuid, p_version integer, p_expected_revision integer, p_allowed boolean) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_hash text; v_cpf text; v_session uuid; v_customer_id uuid; v_unit record;
begin
  if coalesce(p_token,'') !~ '^[A-Za-z0-9_-]{43}$' then return 'invalid_session'; end if;
  v_hash:=encode(extensions.digest(p_token,'sha256'),'hex');
  select s.cpf into v_cpf from public.customer_sessions s where s.token_hash=v_hash and s.revoked_at is null and s.expires_at>clock_timestamp();
  if v_cpf is null then return 'invalid_session'; end if;
  if p_store_id is null or p_version is distinct from 1 or p_expected_revision is null or p_expected_revision not between 0 and 2147483646
    or p_allowed is null then return 'invalid'; end if;

  -- Serialize decisions for this exact customer and unit. Recheck the session after acquiring the customer lock.
  select c.id into v_customer_id from public.customers c
    where c.cpf=v_cpf and c.store_id=p_store_id and c.full_name<>'Titular anonimizado' for update;
  if not found then return 'unavailable'; end if;
  select s.id into v_session from public.customer_sessions s
    where s.token_hash=v_hash and s.cpf=v_cpf and s.revoked_at is null and s.expires_at>clock_timestamp() for share;
  if not found then return 'invalid_session'; end if;

  select u.* into v_unit from private.customer_repurchase_units(v_cpf) u where u.customer_id=v_customer_id and u.store_id=p_store_id;
  if not found or (p_allowed and not v_unit.available)
    or (not v_unit.has_active_relationship and v_unit.revision=0) then return 'unavailable'; end if;
  if v_unit.revision<>p_expected_revision and not (v_unit.revision=p_expected_revision+1 and v_unit.allowed=p_allowed) then return 'stale'; end if;
  if v_unit.allowed is distinct from p_allowed then
    insert into private.customer_repurchase_consent_events(customer_id,store_id,revision,unit_label,allowed,consent_version,customer_session_id)
    values(v_customer_id,p_store_id,v_unit.revision+1,v_unit.store_label,p_allowed,p_version,v_session);
  end if;
  return case when p_allowed then 'granted' else 'revoked' end;
end $_$;
