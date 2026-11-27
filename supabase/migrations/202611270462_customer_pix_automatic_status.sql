create index pix_automatic_authorizations_customer_status_idx
  on public.pix_automatic_authorizations(sale_id,environment,created_at desc,id desc);

-- Customer sessions use the existing CPF lookup and its last_seen_at refresh.
-- Return only the recorded state, with no provider identifiers or payment payload.
create function public.customer_pix_automatic_status(p_token text,p_sale_id uuid,p_environment text)
returns text language sql volatile security definer set search_path='' as $$
  select pa.status
  from public.sales s
  join public.sale_contracts contract on contract.sale_id=s.id and contract.store_id=s.store_id and contract.status='accepted'
  join public.applications a on a.id=s.application_id and a.store_id=s.store_id
  join public.customers c on c.id=a.customer_id and c.store_id=s.store_id
  join public.pix_automatic_authorizations pa on pa.sale_id=s.id and pa.store_id=s.store_id and pa.environment=p_environment
  where s.id=p_sale_id and s.status='active' and p_environment in ('sandbox','production')
    and c.cpf=(select private.customer_session_cpf(p_token))
  order by (pa.status in ('created','active')) desc,pa.created_at desc,pa.id desc
  limit 1;
$$;
revoke all on function public.customer_pix_automatic_status(text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.customer_pix_automatic_status(text,uuid,text) to anon,authenticated;
notify pgrst,'reload schema';
