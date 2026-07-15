-- Board schema: posts, private edit credentials, attachments, and likes.
-- Content mutations are intentionally server-only so the post password cannot
-- be bypassed by calling the Data API directly.

create extension if not exists pg_trgm with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table public.board_posts (
  id bigint generated always as identity primary key,
  author_id uuid not null references auth.users (id) on delete cascade,
  author_name text not null,
  title text not null,
  content text not null,
  is_private boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint board_posts_author_name_length check (
    char_length(btrim(author_name)) between 1 and 50
  ),
  constraint board_posts_title_length check (
    char_length(btrim(title)) between 1 and 200
  ),
  constraint board_posts_content_not_blank check (
    char_length(btrim(content)) >= 1
  )
);

create table private.board_post_credentials (
  post_id bigint primary key references public.board_posts (id) on delete cascade,
  password_hash text not null,
  created_at timestamptz not null default now(),
  constraint board_post_credentials_hash_not_blank check (
    char_length(btrim(password_hash)) >= 20
  )
);

create table public.board_post_attachments (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.board_posts (id) on delete cascade,
  uploader_id uuid not null references auth.users (id) on delete cascade,
  bucket_id text not null default 'board-attachments',
  object_path text not null unique,
  original_name text not null,
  mime_type text,
  size_bytes bigint not null,
  created_at timestamptz not null default now(),
  constraint board_post_attachments_bucket check (
    bucket_id = 'board-attachments'
  ),
  constraint board_post_attachments_name_not_blank check (
    char_length(btrim(original_name)) >= 1
  ),
  constraint board_post_attachments_path_not_blank check (
    char_length(btrim(object_path)) >= 1
  ),
  constraint board_post_attachments_size check (
    size_bytes > 0 and size_bytes <= 10485760
  )
);

create table public.board_post_likes (
  post_id bigint not null references public.board_posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create index board_posts_created_id_idx
  on public.board_posts (created_at desc, id desc);

create index board_posts_author_created_idx
  on public.board_posts (author_id, created_at desc, id desc);

create index board_posts_title_trgm_idx
  on public.board_posts using gin (lower(title) extensions.gin_trgm_ops);

create index board_posts_author_name_trgm_idx
  on public.board_posts using gin (lower(author_name) extensions.gin_trgm_ops);

create index board_post_attachments_post_id_idx
  on public.board_post_attachments (post_id);

create index board_post_attachments_uploader_id_idx
  on public.board_post_attachments (uploader_id);

create index board_post_likes_user_id_idx
  on public.board_post_likes (user_id);

create or replace function private.set_board_post_updated_at()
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

revoke execute on function private.set_board_post_updated_at() from public, anon, authenticated;

create trigger board_posts_set_updated_at
before update on public.board_posts
for each row execute function private.set_board_post_updated_at();

alter table public.board_posts enable row level security;
alter table public.board_post_attachments enable row level security;
alter table public.board_post_likes enable row level security;
alter table private.board_post_credentials enable row level security;

create policy board_posts_select_visible
on public.board_posts
for select
to authenticated
using (
  is_private = false
  or author_id = (select auth.uid())
);

create policy board_post_attachments_select_visible
on public.board_post_attachments
for select
to authenticated
using (
  exists (
    select 1
    from public.board_posts as post
    where post.id = board_post_attachments.post_id
      and (post.is_private = false or post.author_id = (select auth.uid()))
  )
);

create policy board_post_likes_select_visible
on public.board_post_likes
for select
to authenticated
using (
  exists (
    select 1
    from public.board_posts as post
    where post.id = board_post_likes.post_id
      and (post.is_private = false or post.author_id = (select auth.uid()))
  )
);

create policy board_post_likes_insert_own
on public.board_post_likes
for insert
to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.board_posts as post
    where post.id = board_post_likes.post_id
      and (post.is_private = false or post.author_id = (select auth.uid()))
  )
);

create policy board_post_likes_delete_own
on public.board_post_likes
for delete
to authenticated
using (user_id = (select auth.uid()));

-- Explicit Data API exposure. There are deliberately no direct INSERT,
-- UPDATE, or DELETE grants on posts/attachments; a trusted Edge Function will
-- verify ownership and the post password before mutating those records.
revoke all on public.board_posts from anon, authenticated;
revoke all on public.board_post_attachments from anon, authenticated;
revoke all on public.board_post_likes from anon, authenticated;
revoke all on private.board_post_credentials from public, anon, authenticated;

grant usage on schema public to authenticated, service_role;
grant select on public.board_posts to authenticated;
grant select on public.board_post_attachments to authenticated;
grant select, insert, delete on public.board_post_likes to authenticated;
grant usage, select on all sequences in schema public to service_role;

grant usage on schema private to service_role;
grant all on private.board_post_credentials to service_role;
grant all on public.board_posts to service_role;
grant all on public.board_post_attachments to service_role;
grant all on public.board_post_likes to service_role;
