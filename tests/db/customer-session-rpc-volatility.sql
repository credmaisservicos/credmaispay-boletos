-- Regression for PostgREST transaction mode, not just successful invocation in a writable SQL wrapper.
-- Reference: https://docs.postgrest.org/en/stable/references/transactions.html
-- PostgREST POST calls to STABLE/IMMUTABLE functions use READ ONLY transactions.
-- These RPCs authenticate through private.customer_session_cpf, which may UPDATE last_seen_at.
-- PostgreSQL 25006 (read_only_sql_transaction) maps to HTTP 405 in PostgREST.
-- Keep them VOLATILE so POST uses READ WRITE; GET intentionally remains read-only.
-- Run before migration135 to reproduce the metadata failure, and after it to pass.
-- Then verify actual POST /rest/v1/rpc/<name> using native customer token and anon key:
-- customer_interests_page {p_token}; case_followup_customer_decisions {p_token};
-- case_followup_aftersales {p_token}; case_followup_history {p_event_id,p_token}.
-- Expect HTTP200 with the authorized payload (or null for inaccessible identity/entity), never SQL25006/HTTP405.
-- A plain DO/SELECT wrapper in an existing READ WRITE transaction does not test HTTP transaction selection.
do $$
declare v_signature text;v_oid regprocedure;v_volatility "char";
begin
 foreach v_signature in array array[
  'public.customer_interests_page(text,integer,text,text,date,date)',
  'public.case_followup_customer_decisions(text,integer)',
  'public.case_followup_aftersales(text,integer,uuid,text,uuid)',
  'public.case_followup_history(uuid,integer,text)'
 ] loop
  v_oid:=to_regprocedure(v_signature);
  if v_oid is null then raise exception 'Missing customer-session RPC: %',v_signature;end if;
  select provolatile into v_volatility from pg_catalog.pg_proc where oid=v_oid;
  if v_volatility<>'v' then
   raise exception 'Customer-session RPC % is %, requires VOLATILE for writable PostgREST POST; STABLE causes SQL25006/HTTP405',v_signature,v_volatility;
  end if;
 end loop;
end$$;
select 'QA_CUSTOMER_SESSION_RPC_VOLATILITY_PASS';
