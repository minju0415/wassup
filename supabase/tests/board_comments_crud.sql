begin;

do $$
declare
  test_user_id uuid;
  test_post_id bigint;
  test_comment_id bigint;
  matched_rows integer;
begin
  select id into test_user_id from auth.users order by created_at limit 1;
  if test_user_id is null then
    raise exception '댓글 CRUD 테스트에 사용할 인증 사용자가 없습니다.';
  end if;

  insert into public.board_posts (author_id, author_name, title, content)
  values (test_user_id, '댓글테스트사용자', '댓글 CRUD 테스트', '테스트 후 롤백됩니다.')
  returning id into test_post_id;

  insert into public.board_post_comments (post_id, author_id, author_name, content)
  values (test_post_id, test_user_id, '댓글테스트사용자', '댓글 생성 테스트')
  returning id into test_comment_id;

  update public.board_post_comments
  set content = '댓글 수정 테스트'
  where id = test_comment_id and author_id = test_user_id;

  select count(*) into matched_rows
  from public.board_post_comments
  where id = test_comment_id
    and content = '댓글 수정 테스트'
    and updated_at >= created_at;
  if matched_rows <> 1 then
    raise exception '댓글 생성 또는 수정 검증에 실패했습니다.';
  end if;

  delete from public.board_post_comments
  where id = test_comment_id and author_id = test_user_id;

  select count(*) into matched_rows
  from public.board_post_comments
  where id = test_comment_id;
  if matched_rows <> 0 then
    raise exception '댓글 삭제 검증에 실패했습니다.';
  end if;
end;
$$;

rollback;
