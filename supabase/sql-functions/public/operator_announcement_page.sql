CREATE OR REPLACE FUNCTION public.operator_announcement_page(p_page integer DEFAULT 1) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_result jsonb;
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_page is null or p_page not between 1 and 100000 then
    raise exception 'invalid announcement page' using errcode = '22023';
  end if;

  with reads as materialized (
    select r.announcement_id,count(distinct r.store_id) as read_count
    from public.store_announcement_reads r group by r.announcement_id
  ), stats as (
    select count(*) as count,
      count(*) filter(where a.cancelled_at is null and a.visible_from>statement_timestamp()) as scheduled,
      count(*) filter(where a.cancelled_at is not null) as cancelled,
      coalesce(sum(r.read_count),0) as read_total
    from public.store_announcements a left join reads r on r.announcement_id=a.id
  ), bounds as (
    select stats.*,least(p_page,greatest(1,ceil(count/50.0)))::integer as page from stats
  ), visible as (
    select a.id,a.title,a.body,a.audience,a.segment,a.store_id,a.created_at,a.visible_from,a.notified_at,a.cancelled_at
    from public.store_announcements a
    order by a.created_at desc,a.id desc
    offset (select (b.page-1)*50 from bounds b) limit 50
  ), active_stores as materialized (
    select s.id,s.name,s.segment from public.stores s where s.active and s.slug not like 'loja-teste-qa-%'
  ), by_segment as (
    select s.segment,count(*) as count from active_stores s where s.segment is not null group by s.segment
  )
  select to_jsonb(b) || jsonb_build_object(
    'segments',coalesce((select jsonb_agg(s.segment order by s.segment) from by_segment s),'[]'::jsonb),
    'rows',coalesce((
      select jsonb_agg(to_jsonb(a) || jsonb_build_object(
        'read_count',coalesce(r.read_count,0),'target_name',s.name,
        'target_count',case a.audience when 'store' then 1 when 'segment' then coalesce(ns.count,0)
          else (select count(*) from active_stores) end
      ) order by a.created_at desc,a.id desc)
      from visible a left join reads r on r.announcement_id=a.id
      left join active_stores s on s.id=a.store_id
      left join by_segment ns on ns.segment=a.segment
    ),'[]'::jsonb)
  ) into v_result from bounds b;
  return v_result;
end;
$$;
