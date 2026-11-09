-- Native token authentication updates customer_sessions.last_seen_at.
-- PostgREST must run these POST RPCs in READ WRITE transactions; STABLE selects READ ONLY.
-- ALTER preserves the existing bodies, ownership, grants, SECURITY DEFINER and search_path.
alter function public.customer_interests_page(text,integer,text,text,date,date) volatile;
alter function public.case_followup_customer_decisions(text,integer) volatile;
alter function public.case_followup_aftersales(text,integer,uuid,text,uuid) volatile;
alter function public.case_followup_history(uuid,integer,text) volatile;

-- Delivered after the migration commits, so subsequent HTTP requests see the new volatility.
notify pgrst,'reload schema';
