CREATE OR REPLACE FUNCTION public.customer_set_contact_pref(p_token text, p_channel text, p_allowed boolean) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_channel is null or p_channel not in ('whatsapp', 'email') or p_allowed is null then return 'invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  if p_allowed then
    delete from public.contact_optouts where cpf = v_cpf and channel = p_channel;
  else
    insert into public.contact_optouts (cpf, channel, reason) values (v_cpf, p_channel, 'Pedido pelo cliente no app')
    on conflict (cpf, channel) do nothing;
  end if;
  return 'ok';
end;
$$;
