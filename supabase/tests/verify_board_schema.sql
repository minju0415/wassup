select json_build_object(
  'tables', (
    select json_agg(table_schema || '.' || table_name order by table_schema, table_name)
    from information_schema.tables
    where (table_schema = 'public' and table_name in ('board_posts', 'board_post_attachments', 'board_post_likes'))
       or (table_schema = 'private' and table_name = 'board_post_credentials')
  ),
  'rls_enabled', (
    select json_object_agg(schemaname || '.' || tablename, rowsecurity)
    from pg_tables
    where (schemaname = 'public' and tablename in ('board_posts', 'board_post_attachments', 'board_post_likes'))
       or (schemaname = 'private' and tablename = 'board_post_credentials')
  ),
  'policy_count', (
    select count(*)
    from pg_policies
    where tablename in ('board_posts', 'board_post_attachments', 'board_post_likes', 'board_post_credentials')
  ),
  'index_count', (
    select count(*)
    from pg_indexes
    where tablename in ('board_posts', 'board_post_attachments', 'board_post_likes', 'board_post_credentials')
  ),
  'authenticated_grants', (
    select json_agg(distinct table_name || ':' || privilege_type order by table_name || ':' || privilege_type)
    from information_schema.role_table_grants
    where grantee = 'authenticated'
      and table_name in ('board_posts', 'board_post_attachments', 'board_post_likes', 'board_post_credentials')
  )
) as board_schema_check;
