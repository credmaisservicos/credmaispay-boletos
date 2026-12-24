CREATE OR REPLACE FUNCTION private.customer_self_export(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  insert into public.audit_events (event_type, details) values ('lgpd.self_export', jsonb_build_object('cpf_end', right(v_cpf, 4)));
  return jsonb_build_object('generated_at', now(), 'cpf', v_cpf,
    'cadastro', coalesce((select jsonb_agg(jsonb_build_object('nome', c.full_name, 'nascimento', c.birth_date, 'telefone', c.phone, 'email', c.email,
        'endereco', concat_ws(', ', c.address_line, c.address_number, c.address_complement, c.neighborhood, c.city, c.state, c.postal_code), 'profissao', c.occupation, 'renda_centavos', c.monthly_income_cents, 'loja', s.name))
      from public.customers c join public.stores s on s.id = c.store_id where c.cpf = v_cpf), '[]'::jsonb),
    'compras', (select public.customer_overview(p_token) -> 'purchases'),
    'pedidos', (select public.customer_overview(p_token) -> 'requests'),
    'avaliacoes', coalesce((select jsonb_agg(jsonb_build_object('loja', r.store_stars, 'atendimento', r.service_stars, 'comentario', r.comment, 'em', r.created_at)) from public.customer_ratings r where r.cpf = v_cpf), '[]'::jsonb));
end; $$;
