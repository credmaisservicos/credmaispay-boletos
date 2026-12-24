CREATE OR REPLACE FUNCTION public.store_insights(p_days integer) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when (select private.store_can('propostas_ler')) and (select private.store_sees_all())
    then private.store_insights(p_days) end
$$;
