CREATE OR REPLACE FUNCTION public.store_benchmarks() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when (select private.store_can('financeiro_ler')) and (select private.store_can('propostas_ler'))
      and (select private.store_sees_all()) then private.store_benchmarks() end
$$;
