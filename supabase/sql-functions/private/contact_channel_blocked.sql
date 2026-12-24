CREATE OR REPLACE FUNCTION private.contact_channel_blocked(p_cpf text, p_channel text) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select exists(select 1 from public.contact_optouts o
    where o.cpf = p_cpf and o.channel in (p_channel, 'all'));
$$;
