CREATE OR REPLACE FUNCTION public.operator_inbox_messages() RETURNS TABLE(application_id uuid, protocol text, store_name text, body text, created_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select m.application_id, a.protocol, s.name, m.body, m.created_at
  from (select distinct on (application_id) application_id, author_side, body, created_at from public.application_messages order by application_id, created_at desc) m
  join public.applications a on a.id = m.application_id join public.stores s on s.id = a.store_id
  where m.author_side = 'store'
  order by m.created_at;
end; $$;
