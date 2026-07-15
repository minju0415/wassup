import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { invokeBoard } from '../lib/board'
import type { BoardComment, BoardCommentsResponse, BoardListResponse, BoardPostDetail, BoardSearchType } from '../types/board'

const allowedExtensions = '.jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.zip'
const formatDate = (value: string) => new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
const formatDateTime = (value: string) => new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
const formatSize = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`

function PageTitle({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <div className="board-heading"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p>{description}</p></div>
}

export function BoardListPage({ userId }: { userId: string }) {
  const [data, setData] = useState<BoardListResponse | null>(null)
  const [page, setPage] = useState(1)
  const [searchType, setSearchType] = useState<BoardSearchType>('title')
  const [keyword, setKeyword] = useState('')
  const [appliedSearch, setAppliedSearch] = useState({ type: 'title' as BoardSearchType, keyword: '' })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    invokeBoard<BoardListResponse>({ action: 'list', page, searchType: appliedSearch.type, keyword: appliedSearch.keyword })
      .then((response) => { if (active) { setData(response); if (response.page !== page) setPage(response.page) } })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : '게시글을 불러오지 못했습니다.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [page, appliedSearch])

  const pages = useMemo(() => {
    const current = data?.page ?? 1
    const total = data?.totalPages ?? 1
    const start = Math.floor((current - 1) / 5) * 5 + 1
    return Array.from({ length: Math.min(5, total - start + 1) }, (_, index) => start + index)
  }, [data])

  const search = (event: FormEvent) => {
    event.preventDefault()
    setPage(1)
    setAppliedSearch({ type: searchType, keyword: keyword.trim() })
  }

  return (
    <main className="board-page">
      <PageTitle eyebrow="COMMUNITY" title="게시판" description="아이디어와 이야기를 자유롭게 나누어 보세요." />
      <form className="board-search" onSubmit={search}>
        <select aria-label="검색 조건" value={searchType} onChange={(event) => setSearchType(event.target.value as BoardSearchType)}><option value="title">제목</option><option value="author">작성자</option></select>
        <input value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="검색어를 입력하세요" maxLength={100} />
        <button type="submit">검색</button>
      </form>

      <div className="board-toolbar"><p>전체 <strong>{data?.total ?? 0}</strong>개</p><Link className="board-primary-link" to="/board/new">글쓰기</Link></div>
      {error && <p className="board-alert error" role="alert">{error}</p>}
      <div className="board-table-wrap">
        <table className="board-table">
          <thead><tr><th>번호</th><th>제목</th><th>작성자</th><th>조회수</th><th>좋아요</th><th>작성일</th><th><span className="sr-only">관리</span></th></tr></thead>
          <tbody>
            {loading ? <tr><td colSpan={7} className="table-state">게시글을 불러오는 중입니다.</td></tr> : !data?.posts.length ? <tr><td colSpan={7} className="table-state">등록된 게시글이 없습니다.</td></tr> : data.posts.map((post, index) => (
              <tr key={post.id}>
                <td>{data.total - ((data.page - 1) * data.pageSize + index)}</td>
                <td className="post-title-cell"><Link to={`/board/${post.id}`}>{post.is_private && <span className="secret-badge" title="비밀글">비밀</span>}{post.title}</Link></td>
                <td>{post.author_name}</td><td>{post.view_count}</td><td>♥ {post.like_count}</td><td>{formatDate(post.created_at)}</td>
                <td>{post.author_id === userId && <span className="row-actions"><Link to={`/board/${post.id}/edit`}>수정</Link><Link to={`/board/${post.id}?delete=1`}>삭제</Link></span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <nav className="pagination" aria-label="게시판 페이지">
        <button onClick={() => setPage(1)} disabled={(data?.page ?? 1) === 1} aria-label="첫 페이지">«</button>
        <button onClick={() => setPage(Math.max(1, page - 1))} disabled={(data?.page ?? 1) === 1} aria-label="이전 페이지">‹</button>
        {pages.map((number) => <button key={number} className={number === data?.page ? 'active' : ''} onClick={() => setPage(number)} aria-current={number === data?.page ? 'page' : undefined}>{number}</button>)}
        <button onClick={() => setPage(Math.min(data?.totalPages ?? 1, page + 1))} disabled={(data?.page ?? 1) === (data?.totalPages ?? 1)} aria-label="다음 페이지">›</button>
        <button onClick={() => setPage(data?.totalPages ?? 1)} disabled={(data?.page ?? 1) === (data?.totalPages ?? 1)} aria-label="마지막 페이지">»</button>
      </nav>
    </main>
  )
}

export function BoardDetailPage({ userId }: { userId: string }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const postId = Number(id)
  const [post, setPost] = useState<BoardPostDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(new URLSearchParams(window.location.search).has('delete'))
  const [deletePassword, setDeletePassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [comments, setComments] = useState<BoardCommentsResponse | null>(null)
  const [commentPage, setCommentPage] = useState(1)
  const [commentContent, setCommentContent] = useState('')
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null)
  const [editingContent, setEditingContent] = useState('')
  const [commentsLoading, setCommentsLoading] = useState(false)
  const [commentSubmitting, setCommentSubmitting] = useState(false)
  const [commentError, setCommentError] = useState('')
  const loadedPostId = useRef<number | null>(null)

  useEffect(() => {
    if (!Number.isInteger(postId) || postId < 1 || loadedPostId.current === postId) return
    loadedPostId.current = postId
    setLoading(true); setError('')
    invokeBoard<{ post: BoardPostDetail }>({ action: 'detail', postId, incrementView: true })
      .then(({ post: nextPost }) => setPost(nextPost))
      .catch((reason) => setError(reason instanceof Error ? reason.message : '게시글을 불러오지 못했습니다.'))
      .finally(() => setLoading(false))
  }, [postId])

  const loadComments = useCallback(async (requestedPage: number) => {
    setCommentsLoading(true); setCommentError('')
    try {
      const response = await invokeBoard<BoardCommentsResponse>({ action: 'list-comments', postId, page: requestedPage })
      setComments(response)
      setCommentPage(response.page)
    } catch (reason) {
      setCommentError(reason instanceof Error ? reason.message : '댓글을 불러오지 못했습니다.')
    } finally {
      setCommentsLoading(false)
    }
  }, [postId])

  useEffect(() => {
    if (!post) return
    void loadComments(commentPage)
  }, [post, commentPage, loadComments])

  const toggleLike = async () => {
    if (!post) return
    try {
      const result = await invokeBoard<{ liked: boolean; likeCount: number }>({ action: 'toggle-like', postId })
      setPost({ ...post, is_liked: result.liked, like_count: result.likeCount })
    } catch (reason) { setError(reason instanceof Error ? reason.message : '좋아요 처리에 실패했습니다.') }
  }

  const remove = async (event: FormEvent) => {
    event.preventDefault(); setSubmitting(true); setError('')
    try { await invokeBoard({ action: 'delete', postId, password: deletePassword }); navigate('/board', { replace: true }) }
    catch (reason) { setError(reason instanceof Error ? reason.message : '삭제하지 못했습니다.') }
    finally { setSubmitting(false) }
  }

  const createComment = async (event: FormEvent) => {
    event.preventDefault(); setCommentSubmitting(true); setCommentError('')
    try {
      await invokeBoard({ action: 'create-comment', postId, content: commentContent })
      setCommentContent('')
      await loadComments(Number.MAX_SAFE_INTEGER)
    } catch (reason) {
      setCommentError(reason instanceof Error ? reason.message : '댓글을 등록하지 못했습니다.')
    } finally {
      setCommentSubmitting(false)
    }
  }

  const startEditingComment = (comment: BoardComment) => {
    setEditingCommentId(comment.id)
    setEditingContent(comment.content)
    setCommentError('')
  }

  const updateComment = async (event: FormEvent) => {
    event.preventDefault()
    if (!editingCommentId) return
    setCommentSubmitting(true); setCommentError('')
    try {
      const { comment } = await invokeBoard<{ comment: BoardComment }>({ action: 'update-comment', commentId: editingCommentId, content: editingContent })
      setComments((current) => current ? { ...current, comments: current.comments.map((item) => item.id === comment.id ? comment : item) } : current)
      setEditingCommentId(null); setEditingContent('')
    } catch (reason) {
      setCommentError(reason instanceof Error ? reason.message : '댓글을 수정하지 못했습니다.')
    } finally {
      setCommentSubmitting(false)
    }
  }

  const deleteComment = async (commentId: number) => {
    if (!window.confirm('댓글을 삭제하시겠습니까?')) return
    setCommentSubmitting(true); setCommentError('')
    try {
      await invokeBoard({ action: 'delete-comment', commentId })
      if (editingCommentId === commentId) { setEditingCommentId(null); setEditingContent('') }
      await loadComments(commentPage)
    } catch (reason) {
      setCommentError(reason instanceof Error ? reason.message : '댓글을 삭제하지 못했습니다.')
    } finally {
      setCommentSubmitting(false)
    }
  }

  const commentPages = useMemo(() => {
    const current = comments?.page ?? 1
    const total = comments?.totalPages ?? 1
    const start = Math.floor((current - 1) / 5) * 5 + 1
    return Array.from({ length: Math.min(5, total - start + 1) }, (_, index) => start + index)
  }, [comments])

  if (loading) return <main className="board-page"><div className="board-loading">게시글을 불러오는 중입니다.</div></main>
  if (!post) return <main className="board-page"><p className="board-alert error">{error || '게시글을 찾을 수 없습니다.'}</p><Link to="/board">목록으로</Link></main>
  const mine = post.author_id === userId

  return (
    <main className="board-page detail-page">
      <div className="detail-top"><Link to="/board">← 목록으로</Link>{mine && <div><Link to={`/board/${post.id}/edit`}>수정</Link><button type="button" onClick={() => setDeleteOpen(true)}>삭제</button></div>}</div>
      <article className="post-detail">
        <header>{post.is_private && <span className="secret-badge">비밀글</span>}<h1>{post.title}</h1><div><span>{post.author_name}</span><span>조회 {post.view_count}</span><time>{formatDateTime(post.created_at)}</time></div></header>
        <div className="post-content">{post.content}</div>
        {!!post.attachments.length && <section className="attachment-list"><h2>첨부파일</h2>{post.attachments.map((file) => file.url ? <a key={file.id} href={file.url} target="_blank" rel="noreferrer"><span>↧ {file.original_name}</span><small>{formatSize(file.size_bytes)}</small></a> : <div key={file.id}>{file.original_name}</div>)}</section>}
        <button className={`like-button ${post.is_liked ? 'liked' : ''}`} type="button" onClick={toggleLike}>♥ <span>{post.like_count}</span></button>
      </article>
      {error && <p className="board-alert error" role="alert">{error}</p>}
      {deleteOpen && mine && <form className="delete-panel" onSubmit={remove}><h2>게시글 삭제</h2><p>삭제하면 게시글과 첨부파일을 복구할 수 없습니다.</p><input type="password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} placeholder="게시글 비밀번호" minLength={6} required /><div><button type="button" onClick={() => setDeleteOpen(false)}>취소</button><button className="danger" disabled={submitting}>{submitting ? '삭제 중...' : '완전히 삭제'}</button></div></form>}
      <section className="comment-section" aria-labelledby="comment-heading">
        <div className="comment-heading"><h2 id="comment-heading">댓글 <span>{comments?.total ?? 0}</span></h2><p>서로를 존중하는 댓글을 남겨주세요.</p></div>
        <form className="comment-form" onSubmit={createComment}>
          <label className="sr-only" htmlFor="new-comment">댓글 내용</label>
          <textarea id="new-comment" value={commentContent} onChange={(event) => setCommentContent(event.target.value)} maxLength={2000} rows={3} placeholder="댓글을 입력하세요." required />
          <div><small>{commentContent.length} / 2000</small><button disabled={commentSubmitting}>{commentSubmitting ? '등록 중...' : '댓글 등록'}</button></div>
        </form>
        {commentError && <p className="board-alert error" role="alert">{commentError}</p>}
        <div className="comment-list">
          {commentsLoading ? <p className="comment-state">댓글을 불러오는 중입니다.</p> : !comments?.comments.length ? <p className="comment-state">첫 댓글을 남겨보세요.</p> : comments.comments.map((comment) => (
            <article className="comment-item" key={comment.id}>
              <header><strong>{comment.author_name}</strong><time>{formatDateTime(comment.created_at)}</time>{comment.updated_at !== comment.created_at && <span>수정됨</span>}</header>
              {editingCommentId === comment.id ? (
                <form className="comment-edit-form" onSubmit={updateComment}>
                  <textarea value={editingContent} onChange={(event) => setEditingContent(event.target.value)} maxLength={2000} rows={3} required autoFocus />
                  <div><button type="button" onClick={() => { setEditingCommentId(null); setEditingContent('') }}>취소</button><button disabled={commentSubmitting}>수정 완료</button></div>
                </form>
              ) : <p>{comment.content}</p>}
              {comment.author_id === userId && editingCommentId !== comment.id && <div className="comment-actions"><button type="button" onClick={() => startEditingComment(comment)}>수정</button><button type="button" onClick={() => void deleteComment(comment.id)} disabled={commentSubmitting}>삭제</button></div>}
            </article>
          ))}
        </div>
        {(comments?.totalPages ?? 1) > 1 && <nav className="pagination comment-pagination" aria-label="댓글 페이지">
          <button onClick={() => setCommentPage(1)} disabled={commentPage === 1} aria-label="댓글 첫 페이지">«</button>
          <button onClick={() => setCommentPage(Math.max(1, commentPage - 1))} disabled={commentPage === 1} aria-label="댓글 이전 페이지">‹</button>
          {commentPages.map((number) => <button key={number} className={number === comments?.page ? 'active' : ''} onClick={() => setCommentPage(number)} aria-current={number === comments?.page ? 'page' : undefined}>{number}</button>)}
          <button onClick={() => setCommentPage(Math.min(comments?.totalPages ?? 1, commentPage + 1))} disabled={commentPage === comments?.totalPages} aria-label="댓글 다음 페이지">›</button>
          <button onClick={() => setCommentPage(comments?.totalPages ?? 1)} disabled={commentPage === comments?.totalPages} aria-label="댓글 마지막 페이지">»</button>
        </nav>}
      </section>
    </main>
  )
}

export function BoardFormPage({ mode, userId }: { mode: 'create' | 'edit'; userId: string }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const postId = Number(id)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [password, setPassword] = useState('')
  const [isPrivate, setIsPrivate] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [existing, setExisting] = useState<BoardPostDetail['attachments']>([])
  const [removedIds, setRemovedIds] = useState<number[]>([])
  const [loading, setLoading] = useState(mode === 'edit')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (mode !== 'edit') return
    invokeBoard<{ post: BoardPostDetail }>({ action: 'detail', postId, incrementView: false })
      .then(({ post }) => {
        if (post.author_id !== userId) throw new Error('수정 권한이 없습니다.')
        setTitle(post.title); setContent(post.content); setIsPrivate(post.is_private); setExisting(post.attachments)
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : '게시글을 불러오지 못했습니다.'))
      .finally(() => setLoading(false))
  }, [mode, postId, userId])

  const selectFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? [])
    const remainingExisting = existing.filter((file) => !removedIds.includes(file.id)).length
    if (remainingExisting + files.length + selected.length > 5) { setError('첨부파일은 게시글당 최대 5개입니다.'); event.target.value = ''; return }
    if (selected.some((file) => file.size > 10 * 1024 * 1024)) { setError('파일당 최대 크기는 10MB입니다.'); event.target.value = ''; return }
    setFiles([...files, ...selected]); setError(''); event.target.value = ''
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setSubmitting(true); setError('')
    const form = new FormData()
    form.append('action', mode === 'create' ? 'create' : 'update')
    if (mode === 'edit') form.append('postId', String(postId))
    form.append('title', title); form.append('content', content); form.append('password', password); form.append('isPrivate', String(isPrivate))
    form.append('removeAttachmentIds', JSON.stringify(removedIds))
    files.forEach((file) => form.append('files', file))
    try {
      const result = await invokeBoard<{ id: number }>(form)
      navigate(`/board/${result.id}`, { replace: true })
    } catch (reason) { setError(reason instanceof Error ? reason.message : '게시글을 저장하지 못했습니다.') }
    finally { setSubmitting(false) }
  }

  if (loading) return <main className="board-page"><div className="board-loading">게시글을 불러오는 중입니다.</div></main>
  return (
    <main className="board-page form-page">
      <PageTitle eyebrow={mode === 'create' ? 'NEW POST' : 'EDIT POST'} title={mode === 'create' ? '글쓰기' : '게시글 수정'} description={mode === 'create' ? '작성자명은 안전한 임의 이름으로 자동 생성됩니다.' : '수정하려면 작성할 때 설정한 비밀번호가 필요합니다.'} />
      <form className="board-form" onSubmit={submit}>
        <label htmlFor="post-title">제목 <span>*</span></label><input id="post-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required />
        <label htmlFor="post-password">게시글 비밀번호 <span>*</span></label><input id="post-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} placeholder={mode === 'edit' ? '기존 게시글 비밀번호' : '수정·삭제 시 사용할 6자 이상의 비밀번호'} required />
        <label htmlFor="post-content">내용 <span>*</span></label><textarea id="post-content" value={content} onChange={(event) => setContent(event.target.value)} rows={14} required />
        <label htmlFor="post-files">첨부파일</label><div className="file-picker"><input id="post-files" type="file" multiple accept={allowedExtensions} onChange={selectFiles} /><p>이미지, PDF, TXT, Word, Excel, ZIP · 파일당 10MB · 최대 5개</p></div>
        {(existing.length > 0 || files.length > 0) && <div className="selected-files">
          {existing.map((file) => <div key={file.id} className={removedIds.includes(file.id) ? 'removed' : ''}><span>{file.original_name} <small>{formatSize(file.size_bytes)}</small></span><button type="button" onClick={() => setRemovedIds((ids) => ids.includes(file.id) ? ids.filter((value) => value !== file.id) : [...ids, file.id])}>{removedIds.includes(file.id) ? '복원' : '삭제'}</button></div>)}
          {files.map((file, index) => <div key={`${file.name}-${index}`}><span>{file.name} <small>{formatSize(file.size)}</small></span><button type="button" onClick={() => setFiles(files.filter((_, fileIndex) => fileIndex !== index))}>제외</button></div>)}
        </div>}
        <label className="secret-check"><input type="checkbox" checked={isPrivate} onChange={(event) => setIsPrivate(event.target.checked)} /><span><strong>비밀글로 작성</strong><small>작성자 본인에게만 표시됩니다.</small></span></label>
        {error && <p className="board-alert error" role="alert">{error}</p>}
        <div className="form-actions"><Link to={mode === 'edit' ? `/board/${postId}` : '/board'}>취소</Link><button disabled={submitting}>{submitting ? '저장 중...' : mode === 'create' ? '게시글 등록' : '수정 완료'}</button></div>
      </form>
    </main>
  )
}
