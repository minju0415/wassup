create table public.board_post_comments (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.board_posts (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  author_name text not null,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint board_post_comments_author_name_length check (
    char_length(btrim(author_name)) between 1 and 50
  ),
  constraint board_post_comments_content_length check (
    char_length(btrim(content)) between 1 and 2000
  )
);

create index board_post_comments_post_created_idx
  on public.board_post_comments (post_id, created_at, id);

create index board_post_comments_author_id_idx
  on public.board_post_comments (author_id);

create or replace function private.set_board_comment_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke execute on function private.set_board_comment_updated_at()
from public, anon, authenticated;

create trigger board_post_comments_set_updated_at
before update of content on public.board_post_comments
for each row execute function private.set_board_comment_updated_at();

alter table public.board_post_comments enable row level security;

create policy board_post_comments_select_visible
on public.board_post_comments
for select
to authenticated
using (
  exists (
    select 1
    from public.board_posts as post
    where post.id = board_post_comments.post_id
      and (post.is_private = false or post.author_id = (select auth.uid()))
  )
);

revoke all on public.board_post_comments from anon, authenticated;
grant select on public.board_post_comments to authenticated;
grant all on public.board_post_comments to service_role;
grant usage, select on sequence public.board_post_comments_id_seq to service_role;
