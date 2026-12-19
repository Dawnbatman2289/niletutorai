-- Ranked page retrieval for the slide-grounded tutor.
-- SECURITY INVOKER preserves the caller's file_pages RLS visibility.
create or replace function public.search_file_pages(
  p_file_id uuid,
  p_query text,
  p_limit integer default 8
)
returns table (
  id uuid,
  page_number integer,
  text text
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select
    fp.id,
    fp.page_number,
    fp.text
  from public.file_pages as fp
  where fp.file_id = p_file_id
    and fp.search_vector @@ websearch_to_tsquery('english', p_query)
  order by
    ts_rank_cd(fp.search_vector, websearch_to_tsquery('english', p_query)) desc,
    fp.page_number asc
  limit least(greatest(coalesce(p_limit, 8), 1), 20);
$$;

revoke all on function public.search_file_pages(uuid, text, integer) from public, anon;
grant execute on function public.search_file_pages(uuid, text, integer) to authenticated;
