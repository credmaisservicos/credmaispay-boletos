CREATE OR REPLACE FUNCTION private.contract_late_rates(p_body text) RETURNS TABLE(fee_bps integer, interest_bps integer)
    LANGUAGE sql IMMUTABLE STRICT
    SET search_path TO ''
    AS $$
  with matches as (
    select replace(m[1],',','.')::numeric*100 fee,replace(m[2],',','.')::numeric*100 interest
    from regexp_matches(p_body,
      '(?:^|\n)(?:Sobre a parcela vencida incidem |4\. ATRASO\. )multa de ([0-9]{1,3}(?:[.,][0-9]{1,2})?)% e juros de ([0-9]{1,3}(?:[.,][0-9]{1,2})?)% ao mês, proporcionais aos dias',
      'gi') m
  )
  select min(fee)::integer,min(interest)::integer from matches
  having count(*)=1 and min(fee) between 0 and 200 and min(interest) between 0 and 100;
$$;
