import { createClient } from 'npm:@supabase/supabase-js@2.52.1'
import postgres from 'npm:postgres@3.4.9'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const BUCKET = 'board-attachments'
const PAGE_SIZE = 10
const MY_PAGE_SIZE = 5
const COMMENT_PAGE_SIZE = 20
const MAX_COMMENT_LENGTH = 2000
const MAX_FILES = 5
const MAX_FILE_SIZE = 10 * 1024 * 1024
const PASSWORD_ITERATIONS = 210_000
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const allowedMimeTypes = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf', 'text/plain',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/zip', 'application/x-zip-compressed',
])

const databaseUrl = Deno.env.get('SUPABASE_DB_URL')
const supabaseUrl = Deno.env.get('SUPABASE_URL')
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

if (!databaseUrl || !supabaseUrl || !anonKey || !serviceRoleKey) {
  throw new Error('Supabase 서버 환경변수가 누락되었습니다.')
}

const sql = postgres(databaseUrl, { max: 1, prepare: false, idle_timeout: 20 })
const storageAdmin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } })

class ApiError extends Error {
  constructor(message: string, readonly status = 400) { super(message) }
}

const json = (body: unknown, status = 200) => Response.json(body, {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
})

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0))

async function derivePassword(password: string, salt: Uint8Array, iterations: number) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, 256)
  return new Uint8Array(bits)
}

async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = await derivePassword(password, salt, PASSWORD_ITERATIONS)
  return `pbkdf2_sha256$${PASSWORD_ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`
}

async function verifyPassword(password: string, encoded: string) {
  const [algorithm, iterationsText, saltText, expectedText] = encoded.split('$')
  if (algorithm !== 'pbkdf2_sha256' || !iterationsText || !saltText || !expectedText) return false
  const actual = await derivePassword(password, fromBase64(saltText), Number(iterationsText))
  const expected = fromBase64(expectedText)
  if (actual.length !== expected.length) return false
  let difference = 0
  for (let index = 0; index < actual.length; index += 1) difference |= actual[index] ^ expected[index]
  return difference === 0
}

function randomDisplayName() {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return `사용자-${Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('')}`
}

async function ensureProfile(transaction: postgres.TransactionSql, userId: string) {
  const current = await transaction<{ display_name: string }[]>`
    select display_name from private.board_profiles where user_id = ${userId}::uuid
  `
  if (current[0]) return current[0].display_name

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const displayName = randomDisplayName()
    const inserted = await transaction<{ display_name: string }[]>`
      insert into private.board_profiles (user_id, display_name)
      values (${userId}::uuid, ${displayName})
      on conflict do nothing
      returning display_name
    `
    if (inserted[0]) return inserted[0].display_name
    const existing = await transaction<{ display_name: string }[]>`
      select display_name from private.board_profiles where user_id = ${userId}::uuid
    `
    if (existing[0]) return existing[0].display_name
  }
  throw new ApiError('작성자명을 생성하지 못했습니다.', 500)
}

function validateText(title: string, content: string, password: string) {
  if (!title.trim() || title.trim().length > 200) throw new ApiError('제목은 1~200자로 입력해 주세요.')
  if (!content.trim()) throw new ApiError('내용을 입력해 주세요.')
  if (password.length < 6) throw new ApiError('게시글 비밀번호는 6자 이상이어야 합니다.')
}

function validateComment(content: string) {
  const trimmed = content.trim()
  if (!trimmed || trimmed.length > MAX_COMMENT_LENGTH) {
    throw new ApiError(`댓글은 1~${MAX_COMMENT_LENGTH}자로 입력해 주세요.`)
  }
  return trimmed
}

function requireId(value: unknown, label: string) {
  const id = Number(value)
  if (!Number.isInteger(id) || id < 1) throw new ApiError(`올바르지 않은 ${label}입니다.`)
  return id
}

function validateFiles(files: File[]) {
  if (files.length > MAX_FILES) throw new ApiError(`첨부파일은 최대 ${MAX_FILES}개까지 가능합니다.`)
  for (const file of files) {
    if (file.size <= 0 || file.size > MAX_FILE_SIZE) throw new ApiError(`${file.name}: 파일은 10MB 이하여야 합니다.`)
    if (!allowedMimeTypes.has(file.type)) throw new ApiError(`${file.name}: 지원하지 않는 파일 형식입니다.`)
  }
}

function safeFileName(name: string) {
  const extension = name.includes('.') ? `.${name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}` : ''
  return `${crypto.randomUUID()}${extension}`
}

async function authenticate(request: Request) {
  const authorization = request.headers.get('Authorization')
  const token = authorization?.replace(/^Bearer\s+/i, '')
  if (!token) throw new ApiError('로그인이 필요합니다.', 401)
  const client = createClient(supabaseUrl!, anonKey!, { auth: { persistSession: false } })
  const { data, error } = await client.auth.getUser(token)
  if (error || !data.user) throw new ApiError('로그인 세션이 유효하지 않습니다.', 401)
  return data.user
}

async function listPosts(userId: string, payload: Record<string, unknown>) {
  const page = Math.max(1, Number(payload.page) || 1)
  const searchType = payload.searchType === 'author' ? 'author' : 'title'
  const keyword = String(payload.keyword ?? '').trim().slice(0, 100)
  const pattern = `%${keyword}%`
  const totals = await sql<{ count: number }[]>`
    select count(*)::int as count
    from public.board_posts post
    where (post.is_private = false or post.author_id = ${userId}::uuid)
      and (${keyword} = '' or (${searchType} = 'title' and post.title ilike ${pattern})
        or (${searchType} = 'author' and post.author_name ilike ${pattern}))
  `
  const total = totals[0]?.count ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const safeOffset = (safePage - 1) * PAGE_SIZE

  const posts = await sql`
    select post.id, post.author_id, post.author_name, post.title, post.is_private,
      post.created_at, post.updated_at, post.view_count,
      count(like_row.user_id)::int as like_count
    from public.board_posts post
    left join public.board_post_likes like_row on like_row.post_id = post.id
    where (post.is_private = false or post.author_id = ${userId}::uuid)
      and (${keyword} = '' or (${searchType} = 'title' and post.title ilike ${pattern})
        or (${searchType} = 'author' and post.author_name ilike ${pattern}))
    group by post.id
    order by post.created_at desc, post.id desc
    limit ${PAGE_SIZE} offset ${safeOffset}
  `
  return { posts, page: safePage, total, totalPages, pageSize: PAGE_SIZE }
}

async function getMyPage(userId: string, payload: Record<string, unknown>) {
  const requestedPage = Math.max(1, Number(payload.page) || 1)
  const keyword = String(payload.keyword ?? '').trim().slice(0, 100)
  const pattern = `%${keyword}%`

  const statsRows = await sql<{
    liked_posts: number
    private_posts: number
    posts: number
    this_month_posts: number
  }[]>`
    select
      (select count(*)::int from public.board_post_likes where user_id = ${userId}::uuid) as liked_posts,
      count(*) filter (where post.is_private)::int as private_posts,
      count(*)::int as posts,
      count(*) filter (
        where post.created_at >= date_trunc('month', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'
      )::int as this_month_posts
    from public.board_posts post
    where post.author_id = ${userId}::uuid
  `

  const totals = await sql<{ count: number }[]>`
    select count(*)::int as count
    from public.board_posts post
    where post.author_id = ${userId}::uuid
      and post.is_private = true
      and (${keyword} = '' or post.title ilike ${pattern})
  `
  const total = totals[0]?.count ?? 0
  const totalPages = Math.max(1, Math.ceil(total / MY_PAGE_SIZE))
  const page = Math.min(requestedPage, totalPages)
  const posts = await sql`
    select post.id, post.title, post.created_at, post.updated_at, post.view_count,
      count(like_row.user_id)::int as like_count
    from public.board_posts post
    left join public.board_post_likes like_row on like_row.post_id = post.id
    where post.author_id = ${userId}::uuid
      and post.is_private = true
      and (${keyword} = '' or post.title ilike ${pattern})
    group by post.id
    order by post.created_at desc, post.id desc
    limit ${MY_PAGE_SIZE} offset ${(page - 1) * MY_PAGE_SIZE}
  `
  const stats = statsRows[0] ?? { liked_posts: 0, private_posts: 0, posts: 0, this_month_posts: 0 }
  return {
    stats: {
      likedPosts: stats.liked_posts,
      privatePosts: stats.private_posts,
      posts: stats.posts,
      thisMonthPosts: stats.this_month_posts,
    },
    privatePosts: posts,
    page,
    total,
    totalPages,
    pageSize: MY_PAGE_SIZE,
  }
}

async function getDetail(userId: string, postId: number, incrementView: boolean) {
  if (incrementView) {
    const incremented = await sql`
      update public.board_posts
      set view_count = view_count + 1
      where id = ${postId}
        and (is_private = false or author_id = ${userId}::uuid)
      returning id
    `
    if (!incremented[0]) throw new ApiError('게시글을 찾을 수 없습니다.', 404)
  }

  const posts = await sql`
    select post.id, post.author_id, post.author_name, post.title, post.content,
      post.is_private, post.created_at, post.updated_at, post.view_count,
      count(distinct like_row.user_id)::int as like_count,
      bool_or(like_row.user_id = ${userId}::uuid) as is_liked
    from public.board_posts post
    left join public.board_post_likes like_row on like_row.post_id = post.id
    where post.id = ${postId}
      and (post.is_private = false or post.author_id = ${userId}::uuid)
    group by post.id
  `
  if (!posts[0]) throw new ApiError('게시글을 찾을 수 없습니다.', 404)

  const rows = await sql`
    select id, original_name, mime_type, size_bytes, object_path
    from public.board_post_attachments where post_id = ${postId} order by id
  `
  const attachments = await Promise.all(rows.map(async (row) => {
    const { data } = await storageAdmin.storage.from(BUCKET).createSignedUrl(String(row.object_path), 3600)
    return { id: row.id, original_name: row.original_name, mime_type: row.mime_type, size_bytes: row.size_bytes, url: data?.signedUrl ?? null }
  }))
  return { post: { ...posts[0], is_liked: Boolean(posts[0].is_liked), attachments } }
}

async function createPost(userId: string, form: FormData) {
  const title = String(form.get('title') ?? '').trim()
  const content = String(form.get('content') ?? '').trim()
  const password = String(form.get('password') ?? '')
  const isPrivate = String(form.get('isPrivate')) === 'true'
  const files = form.getAll('files').filter((item): item is File => item instanceof File && item.size > 0)
  validateText(title, content, password)
  validateFiles(files)
  const passwordHash = await hashPassword(password)

  const post = await sql.begin(async (transaction) => {
    const displayName = await ensureProfile(transaction, userId)
    const inserted = await transaction<{ id: number }[]>`
      insert into public.board_posts (author_id, author_name, title, content, is_private)
      values (${userId}::uuid, ${displayName}, ${title}, ${content}, ${isPrivate})
      returning id
    `
    await transaction`
      insert into private.board_post_credentials (post_id, password_hash)
      values (${inserted[0].id}, ${passwordHash})
    `
    return inserted[0]
  })

  const uploadedPaths: string[] = []
  try {
    for (const file of files) {
      const objectPath = `${userId}/${post.id}/${safeFileName(file.name)}`
      const { error } = await storageAdmin.storage.from(BUCKET).upload(objectPath, file, { contentType: file.type, upsert: false })
      if (error) throw new ApiError(`파일 업로드 실패: ${file.name}`, 500)
      uploadedPaths.push(objectPath)
      await sql`
        insert into public.board_post_attachments
          (post_id, uploader_id, object_path, original_name, mime_type, size_bytes)
        values (${post.id}, ${userId}::uuid, ${objectPath}, ${file.name}, ${file.type}, ${file.size})
      `
    }
  } catch (error) {
    if (uploadedPaths.length) await storageAdmin.storage.from(BUCKET).remove(uploadedPaths)
    await sql`delete from public.board_posts where id = ${post.id}`
    throw error
  }
  return { id: post.id }
}

async function getOwnedPost(userId: string, postId: number, password: string) {
  const rows = await sql<{ password_hash: string }[]>`
    select credential.password_hash
    from public.board_posts post
    join private.board_post_credentials credential on credential.post_id = post.id
    where post.id = ${postId} and post.author_id = ${userId}::uuid
  `
  if (!rows[0]) throw new ApiError('수정 또는 삭제 권한이 없습니다.', 403)
  if (!(await verifyPassword(password, rows[0].password_hash))) throw new ApiError('게시글 비밀번호가 올바르지 않습니다.', 403)
}

async function updatePost(userId: string, form: FormData) {
  const postId = Number(form.get('postId'))
  const title = String(form.get('title') ?? '').trim()
  const content = String(form.get('content') ?? '').trim()
  const password = String(form.get('password') ?? '')
  const isPrivate = String(form.get('isPrivate')) === 'true'
  const files = form.getAll('files').filter((item): item is File => item instanceof File && item.size > 0)
  const removeIds = JSON.parse(String(form.get('removeAttachmentIds') ?? '[]')) as unknown
  if (!Number.isInteger(postId) || postId < 1) throw new ApiError('잘못된 게시글 번호입니다.')
  if (!Array.isArray(removeIds) || !removeIds.every(Number.isInteger)) throw new ApiError('첨부파일 요청이 올바르지 않습니다.')
  validateText(title, content, password)
  validateFiles(files)
  await getOwnedPost(userId, postId, password)

  const existing = await sql`select id, object_path from public.board_post_attachments where post_id = ${postId}`
  const removable = existing.filter((row) => removeIds.includes(Number(row.id)))
  if (existing.length - removable.length + files.length > MAX_FILES) throw new ApiError(`첨부파일은 최대 ${MAX_FILES}개까지 가능합니다.`)

  const uploaded: Array<{ path: string; file: File }> = []
  try {
    for (const file of files) {
      const path = `${userId}/${postId}/${safeFileName(file.name)}`
      const { error } = await storageAdmin.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false })
      if (error) throw new ApiError(`파일 업로드 실패: ${file.name}`, 500)
      uploaded.push({ path, file })
    }
    await sql.begin(async (transaction) => {
      await transaction`
        update public.board_posts set title = ${title}, content = ${content}, is_private = ${isPrivate}
        where id = ${postId} and author_id = ${userId}::uuid
      `
      if (removable.length) await transaction`
        delete from public.board_post_attachments
        where post_id = ${postId} and id in ${transaction(removable.map((row) => Number(row.id)))}
      `
      for (const item of uploaded) await transaction`
        insert into public.board_post_attachments
          (post_id, uploader_id, object_path, original_name, mime_type, size_bytes)
        values (${postId}, ${userId}::uuid, ${item.path}, ${item.file.name}, ${item.file.type}, ${item.file.size})
      `
    })
  } catch (error) {
    if (uploaded.length) await storageAdmin.storage.from(BUCKET).remove(uploaded.map((item) => item.path))
    throw error
  }
  if (removable.length) await storageAdmin.storage.from(BUCKET).remove(removable.map((row) => String(row.object_path)))
  return { id: postId }
}

async function deletePost(userId: string, postId: number, password: string) {
  await getOwnedPost(userId, postId, password)
  const attachments = await sql`select object_path from public.board_post_attachments where post_id = ${postId}`
  await sql`delete from public.board_posts where id = ${postId} and author_id = ${userId}::uuid`
  if (attachments.length) await storageAdmin.storage.from(BUCKET).remove(attachments.map((row) => String(row.object_path)))
  return { deleted: true }
}

async function toggleLike(userId: string, postId: number) {
  const visible = await sql`
    select id from public.board_posts where id = ${postId}
      and (is_private = false or author_id = ${userId}::uuid)
  `
  if (!visible[0]) throw new ApiError('게시글을 찾을 수 없습니다.', 404)
  const existing = await sql`
    delete from public.board_post_likes where post_id = ${postId} and user_id = ${userId}::uuid returning post_id
  `
  let liked = false
  if (!existing[0]) {
    await sql`insert into public.board_post_likes (post_id, user_id) values (${postId}, ${userId}::uuid)`
    liked = true
  }
  const count = await sql<{ count: number }[]>`select count(*)::int as count from public.board_post_likes where post_id = ${postId}`
  return { liked, likeCount: count[0]?.count ?? 0 }
}

async function requireVisiblePost(userId: string, postId: number) {
  const rows = await sql`
    select id from public.board_posts
    where id = ${postId}
      and (is_private = false or author_id = ${userId}::uuid)
  `
  if (!rows[0]) throw new ApiError('게시글을 찾을 수 없습니다.', 404)
}

async function listComments(userId: string, payload: Record<string, unknown>) {
  const postId = requireId(payload.postId, '게시글 번호')
  await requireVisiblePost(userId, postId)
  const requestedPage = Math.max(1, Number(payload.page) || 1)
  const totals = await sql<{ count: number }[]>`
    select count(*)::int as count
    from public.board_post_comments
    where post_id = ${postId}
  `
  const total = totals[0]?.count ?? 0
  const totalPages = Math.max(1, Math.ceil(total / COMMENT_PAGE_SIZE))
  const page = Math.min(requestedPage, totalPages)
  const comments = await sql`
    select id, post_id, author_id, author_name, content, created_at, updated_at
    from public.board_post_comments
    where post_id = ${postId}
    order by created_at, id
    limit ${COMMENT_PAGE_SIZE} offset ${(page - 1) * COMMENT_PAGE_SIZE}
  `
  return { comments, page, total, totalPages, pageSize: COMMENT_PAGE_SIZE }
}

async function createComment(userId: string, payload: Record<string, unknown>) {
  const postId = requireId(payload.postId, '게시글 번호')
  const content = validateComment(String(payload.content ?? ''))
  const comment = await sql.begin(async (transaction) => {
    const authorName = await ensureProfile(transaction, userId)
    const inserted = await transaction`
      insert into public.board_post_comments (post_id, author_id, author_name, content)
      select post.id, ${userId}::uuid, ${authorName}, ${content}
      from public.board_posts post
      where post.id = ${postId}
        and (post.is_private = false or post.author_id = ${userId}::uuid)
      returning id, post_id, author_id, author_name, content, created_at, updated_at
    `
    if (!inserted[0]) throw new ApiError('게시글을 찾을 수 없습니다.', 404)
    return inserted[0]
  })
  return { comment }
}

async function updateComment(userId: string, payload: Record<string, unknown>) {
  const commentId = requireId(payload.commentId, '댓글 번호')
  const content = validateComment(String(payload.content ?? ''))
  const updated = await sql`
    update public.board_post_comments comment
    set content = ${content}
    from public.board_posts post
    where comment.id = ${commentId}
      and comment.author_id = ${userId}::uuid
      and post.id = comment.post_id
      and (post.is_private = false or post.author_id = ${userId}::uuid)
    returning comment.id, comment.post_id, comment.author_id, comment.author_name,
      comment.content, comment.created_at, comment.updated_at
  `
  if (!updated[0]) throw new ApiError('댓글 수정 권한이 없습니다.', 403)
  return { comment: updated[0] }
}

async function deleteComment(userId: string, payload: Record<string, unknown>) {
  const commentId = requireId(payload.commentId, '댓글 번호')
  const deleted = await sql`
    delete from public.board_post_comments comment
    using public.board_posts post
    where comment.id = ${commentId}
      and comment.author_id = ${userId}::uuid
      and post.id = comment.post_id
      and (post.is_private = false or post.author_id = ${userId}::uuid)
    returning comment.id
  `
  if (!deleted[0]) throw new ApiError('댓글 삭제 권한이 없습니다.', 403)
  return { deleted: true }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return json({ error: '지원하지 않는 요청입니다.' }, 405)

  try {
    const user = await authenticate(request)
    const contentType = request.headers.get('content-type') ?? ''
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData()
      const action = String(form.get('action') ?? '')
      if (action === 'create') return json(await createPost(user.id, form), 201)
      if (action === 'update') return json(await updatePost(user.id, form))
      throw new ApiError('지원하지 않는 작업입니다.')
    }

    const payload = await request.json() as Record<string, unknown>
    const action = String(payload.action ?? '')
    if (action === 'list') return json(await listPosts(user.id, payload))
    if (action === 'mypage') return json(await getMyPage(user.id, payload))
    if (action === 'detail') return json(await getDetail(user.id, Number(payload.postId), payload.incrementView === true))
    if (action === 'delete') return json(await deletePost(user.id, Number(payload.postId), String(payload.password ?? '')))
    if (action === 'toggle-like') return json(await toggleLike(user.id, Number(payload.postId)))
    if (action === 'list-comments') return json(await listComments(user.id, payload))
    if (action === 'create-comment') return json(await createComment(user.id, payload), 201)
    if (action === 'update-comment') return json(await updateComment(user.id, payload))
    if (action === 'delete-comment') return json(await deleteComment(user.id, payload))
    throw new ApiError('지원하지 않는 작업입니다.')
  } catch (error) {
    console.error(error)
    if (error instanceof ApiError) return json({ error: error.message }, error.status)
    return json({ error: '게시판 요청을 처리하지 못했습니다.' }, 500)
  }
})
