CREATE OR REPLACE FUNCTION public.claim_monthly_delivery(p_scope text, p_month date) RETURNS TABLE(delivery_id uuid, delivery_token uuid, payload jsonb)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare d public.operational_deliveries; v_store uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_scope is null or p_scope !~ '^(store:[0-9a-f-]{36}|operator)$' or p_month is null or extract(day from p_month) <> 1 then raise exception 'invalid report'; end if;
  if exists(select 1 from public.monthly_reports_sent where scope = p_scope and month = p_month) then return; end if;
  if p_scope <> 'operator' then
    v_store := substring(p_scope from 7)::uuid;
    if not exists(select 1 from public.stores where id = v_store and active) then return; end if;
  end if;
  d := private.reserve_operational_delivery('monthly', 'monthly:' || p_scope || ':' || p_month, null, v_store, p_scope, p_month);
  if d.id is null then return; end if;
  delivery_id := d.id; delivery_token := d.claim_token; payload := '{}'::jsonb; return next;
end; $_$;
