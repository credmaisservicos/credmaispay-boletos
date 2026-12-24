CREATE OR REPLACE FUNCTION private.valid_cnpj(p text) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO ''
    AS $_$
declare v text := upper(regexp_replace(coalesce(p, ''), '[^0-9A-Za-z]', '', 'g')); w1 integer[] := '{5,4,3,2,9,8,7,6,5,4,3,2}'; w2 integer[] := '{6,5,4,3,2,9,8,7,6,5,4,3,2}'; s integer; d1 integer; d2 integer;
begin
  if v !~ '^[0-9A-Z]{12}[0-9]{2}$' or v ~ '^(.)\1{13}$' then return false; end if;
  s := 0; for i in 1..12 loop s := s + (ascii(substr(v, i, 1)) - 48) * w1[i]; end loop;
  d1 := case when s % 11 < 2 then 0 else 11 - s % 11 end;
  s := 0; for i in 1..13 loop s := s + (ascii(substr(v, i, 1)) - 48) * w2[i]; end loop;
  d2 := case when s % 11 < 2 then 0 else 11 - s % 11 end;
  return d1 = substr(v, 13, 1)::integer and d2 = substr(v, 14, 1)::integer;
end; $_$;
