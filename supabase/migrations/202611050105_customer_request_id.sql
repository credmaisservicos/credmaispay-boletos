-- Return the UUID created by customer_create_request so an attachment is tied to that exact request.
create or replace function public.customer_create_request(p_token text, p_kind text, p_sale_id uuid, p_message text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_store uuid;
  v_name text;
  v_id uuid;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_kind not in ('renegociacao', 'segunda_via', 'atualizar_dados', 'duvida', 'outro', 'mudar_vencimento', 'cancelamento', 'comprovante', 'golpe', 'nao_reconheco')
    or p_message is null or length(trim(p_message)) not between 3 and 2000 or (p_kind = 'nao_reconheco' and p_sale_id is null) then return 'invalid'; end if;
  if (select count(*) from public.customer_requests where cpf = v_cpf and created_at > now() - interval '1 day') >= 10 then return 'too_many'; end if;
  if p_sale_id is not null then
    select s.store_id into v_store
    from public.sales s
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = p_sale_id and c.cpf = v_cpf;
    if v_store is null then return 'invalid'; end if;
  end if;
  select full_name into v_name from public.customers where cpf = v_cpf order by updated_at desc limit 1;
  insert into public.customer_requests (cpf, customer_name, store_id, sale_id, kind, message)
  values (v_cpf, v_name, v_store, p_sale_id, p_kind, trim(p_message)) returning id into v_id;
  insert into public.user_notifications (user_id, store_id, event_type, href, details)
  select m.user_id, coalesce(v_store, (select store_id from public.customers where cpf = v_cpf order by updated_at desc limit 1)),
    case when p_kind = 'nao_reconheco' then 'customer.unrecognized' else 'customer.request' end,
    '/operador/atendimentos', jsonb_build_object('kind', p_kind, 'name', v_name)
  from public.user_memberships m where m.role = 'operator' and m.active;
  return v_id::text;
end $$;

revoke all on function public.customer_create_request(text, text, uuid, text) from public;
grant execute on function public.customer_create_request(text, text, uuid, text) to anon, authenticated;
