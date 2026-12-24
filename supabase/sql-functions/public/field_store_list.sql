CREATE OR REPLACE FUNCTION public.field_store_list() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select private.current_field_agent()) is null then
    raise exception 'field agent required' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('slug', s.slug, 'name', s.name, 'city', s.city, 'state', s.state, 'segment', s.segment)
      order by s.name)
    from public.stores s where s.active and s.slug is not null
  ), '[]'::jsonb);
end;
$$;
