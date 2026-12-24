CREATE OR REPLACE FUNCTION private.valid_cpf(p text) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $_$
declare v text := regexp_replace(coalesce(p, ''), '\D', '', 'g'); s integer; d1 integer; d2 integer;
begin
  if v !~ '^\d{11}$' or v ~ '^(\d)\1{10}$' then return false; end if;
  s := 0; for i in 1..9 loop s := s + substr(v, i, 1)::integer * (11 - i); end loop;
  d1 := (s * 10) % 11; if d1 = 10 then d1 := 0; end if;
  s := 0; for i in 1..10 loop s := s + substr(v, i, 1)::integer * (12 - i); end loop;
  d2 := (s * 10) % 11; if d2 = 10 then d2 := 0; end if;
  return d1 = substr(v, 10, 1)::integer and d2 = substr(v, 11, 1)::integer;
end; $_$;
