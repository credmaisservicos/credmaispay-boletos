-- The RPC uses optional filters and a dynamic limit for page/export requests.
-- Keep parameter-aware plans even when PostgreSQL reuses the connection.
alter function public.operator_sales_page(date,uuid,text,date,date,text,integer,boolean,timestamptz,uuid)
  set plan_cache_mode = 'force_custom_plan';
