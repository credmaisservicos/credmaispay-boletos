CREATE OR REPLACE FUNCTION private.brl(p_cents bigint) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $_$
  select 'R$ ' || translate(trim(to_char(p_cents / 100.0, 'FM999G999G990D00')), ',.', '.,')
$_$;
