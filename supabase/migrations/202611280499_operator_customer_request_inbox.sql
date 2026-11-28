-- The operator inbox exposes request details and contact options in one checked read.
create function public.operator_customer_request_inbox(
  p_filter text, p_query text, p_page integer, p_page_size integer, p_store_id uuid default null, p_request_id uuid default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_credit boolean := (select private.operator_can('credit'));
  v_query text := lower(btrim(coalesce(p_query, '')));
  v_digits text := regexp_replace(v_query, '\D', '', 'g');
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_filter is null or p_filter not in ('abertos', 'respondidos', 'encerrados', 'todos', 'nao-reconhece')
    or p_page is null or p_page not between 1 and 1000000
    or p_page_size is null or p_page_size not between 1 and 100
    or length(coalesce(p_query, '')) > 100 then
    raise exception 'invalid filters' using errcode = '22023';
  end if;

  return (
    with filtered as materialized (
      select r.id, r.created_at
      from public.customer_requests r
      left join public.stores s on s.id = r.store_id
      left join public.sales v on v.id = r.sale_id
      left join public.applications a on a.id = v.application_id
      where (p_store_id is null or r.store_id = p_store_id)
        and (p_filter = 'todos'
          or (p_filter = 'abertos' and r.status = 'open')
          or (p_filter = 'respondidos' and r.status = 'answered')
          or (p_filter = 'encerrados' and r.status in ('closed', 'cancelled'))
          or (p_filter = 'nao-reconhece' and r.kind = 'nao_reconheco'))
        and (v_query = ''
          or position(v_query in lower(concat_ws(' ', r.customer_name, case when v_credit then r.cpf end, r.message, s.name, a.protocol))) > 0
          or (v_credit and v_query ~ '^[0-9.[:space:]-]+$' and length(v_digits) >= 3 and position(v_digits in r.cpf) > 0))
    ), page_ids as materialized (
      select id from filtered order by created_at desc, id desc
      limit p_page_size offset (p_page - 1) * p_page_size
    ), projected as materialized (
      select r.id, case when v_credit then r.cpf else '***.***.***-' || right(r.cpf, 2) end as cpf,
        r.customer_name, r.store_id, r.sale_id, r.kind, r.message, r.status, r.response, r.created_at, r.responded_at
      from public.customer_requests r
      join (select id from page_ids union select p_request_id where p_request_id is not null) ids on ids.id = r.id
    ), active as (
      select id from projected
      order by (id = p_request_id) desc nulls last, created_at desc, id desc limit 1
    ), contacts as (
      select c.id, c.phone, c.updated_at
      from active
      join public.customer_requests r on r.id = active.id
      join public.customers c on c.cpf = r.cpf
      order by c.updated_at desc, c.id desc limit 5
    )
    select jsonb_build_object(
      'count', (select count(*) from filtered),
      'items', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc, r.id desc)
        from projected r join page_ids p on p.id = r.id), '[]'::jsonb),
      'selected', (select to_jsonb(r) from projected r where r.id = p_request_id),
      'contacts', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'phone', c.phone)
        order by c.updated_at desc, c.id desc) from contacts c), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.operator_customer_request_inbox(text, text, integer, integer, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.operator_customer_request_inbox(text, text, integer, integer, uuid, uuid) to authenticated;

