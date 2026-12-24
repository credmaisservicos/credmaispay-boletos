CREATE OR REPLACE FUNCTION public.store_customer_tag(p_customer_id uuid, p_action text, p_tag text DEFAULT NULL::text) RETURNS text[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  -- Same normalization as normalizeCustomerTag() in src/lib/store/customer-tags.ts.
  v_tag text := lower(regexp_replace(btrim(coalesce(p_tag, '')), '\s+', ' ', 'g'));
  v_tags text[];
begin
  if v_store is null or not (select private.store_can('clientes_editar')) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('add', 'remove', 'favorite', 'unfavorite') then
    raise exception 'invalid action' using errcode = '22023';
  end if;
  if (p_action = 'add' and char_length(v_tag) not between 1 and 24)
    or (p_action = 'remove' and char_length(v_tag) not between 1 and 30)
    or (p_action in ('add', 'remove') and v_tag ~ '[[:cntrl:]]') then
    raise exception 'invalid tag' using errcode = '22023';
  end if;
  if not exists (select 1 from public.customers c where c.id = p_customer_id and c.store_id = v_store
    and ((select private.store_sees_all()) or c.created_by = (select auth.uid()) or exists (
      select 1 from public.applications a where a.customer_id = c.id and a.store_id = c.store_id and a.created_by = (select auth.uid())))) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;

  -- Only adding creates the row (an empty row would block deleting the customer, see manage_customer_registration).
  if p_action in ('add', 'favorite') then
    insert into public.store_customer_tags (store_id, customer_id) values (v_store, p_customer_id)
      on conflict (store_id, customer_id) do nothing;
  end if;
  select t.tags into v_tags from public.store_customer_tags t
    where t.store_id = v_store and t.customer_id = p_customer_id for update;
  if not found then return '{}'::text[]; end if;

  if p_action = 'add' and not (v_tag = any (v_tags)) then
    if cardinality(v_tags) >= 8 then raise exception 'too many tags' using errcode = '22023'; end if;
    v_tags := v_tags || v_tag;
  elsif p_action = 'remove' then
    v_tags := array_remove(v_tags, v_tag);
  end if;

  update public.store_customer_tags t
  set tags = v_tags,
      favorite = case p_action when 'favorite' then true when 'unfavorite' then false else t.favorite end,
      updated_at = now()
  where t.store_id = v_store and t.customer_id = p_customer_id;
  return v_tags;
end; $$;
