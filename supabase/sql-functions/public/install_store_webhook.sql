CREATE OR REPLACE FUNCTION public.install_store_webhook(p_store_id uuid, p_request_id uuid, p_url text, p_secret_box text, p_confirmed boolean) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
  perform private.require_store_webhook_admin(p_store_id,true);
  if coalesce(public.store_billing_block(p_store_id),true) then raise exception 'unit is blocked' using errcode='42501'; end if;
  if p_confirmed is distinct from true or p_request_id is null or p_url is null or length(p_url)>2048
    or p_url !~ '^https://[^/?#@[:space:]]+([/?][^#[:space:]]*)?$' or p_url ~ '[[:cntrl:]]'
    or p_secret_box is null or p_secret_box !~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{86}\.[A-Za-z0-9_-]{22}$' then
    raise exception 'invalid or unconfirmed webhook' using errcode='22023';
  end if;
  perform 1 from public.stores where id=p_store_id for update;
  if exists(select 1 from private.store_webhook_endpoints where id=p_request_id and store_id=p_store_id) then return false; end if;
  update private.store_webhook_endpoints set disabled_at=now() where store_id=p_store_id and disabled_at is null;
  insert into private.store_webhook_endpoints(id,store_id,endpoint_url,secret_box) values(p_request_id,p_store_id,p_url,p_secret_box);
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store_id,(select auth.uid()),'integration.webhook_created',jsonb_build_object('webhook_id',p_request_id));
  return true;
end;
$_$;
