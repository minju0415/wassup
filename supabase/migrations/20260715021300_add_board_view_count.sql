alter table public.board_posts
add column view_count bigint not null default 0,
add constraint board_posts_view_count_nonnegative check (view_count >= 0);

drop trigger board_posts_set_updated_at on public.board_posts;

create trigger board_posts_set_updated_at
before update of author_id, author_name, title, content, is_private
on public.board_posts
for each row execute function private.set_board_post_updated_at();
