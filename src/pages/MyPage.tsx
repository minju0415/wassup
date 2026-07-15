import { FormEvent, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { invokeBoard } from '../lib/board'

type MyPageResponse = {
  stats: {
    likedPosts: number
    privatePosts: number
    posts: number
    thisMonthPosts: number
  }
  privatePosts: Array<{
    id: number
    title: string
    created_at: string
    updated_at: string
    view_count: number
    like_count: number
  }>
  page: number
  total: number
  totalPages: number
  pageSize: number
}

const formatDate = (value: string) => new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))

const kpiItems = [
  { key: 'likedPosts', label: '좋아요', description: '내가 좋아요 한 게시글' },
  { key: 'privatePosts', label: '비밀글', description: '내가 작성한 비밀글' },
  { key: 'posts', label: '게시글', description: '내가 작성한 전체 게시글' },
  { key: 'thisMonthPosts', label: '이번 달에 작성한 글', description: '한국 시간 기준 이번 달' },
] as const

export function MyPage() {
  const [data, setData] = useState<MyPageResponse | null>(null)
  const [page, setPage] = useState(1)
  const [keyword, setKeyword] = useState('')
  const [appliedKeyword, setAppliedKeyword] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    invokeBoard<MyPageResponse>({ action: 'mypage', page, keyword: appliedKeyword })
      .then((response) => {
        if (!active) return
        setData(response)
        if (response.page !== page) setPage(response.page)
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : '마이페이지 정보를 불러오지 못했습니다.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [page, appliedKeyword])

  const pages = useMemo(() => {
    const current = data?.page ?? 1
    const total = data?.totalPages ?? 1
    const start = Math.floor((current - 1) / 5) * 5 + 1
    return Array.from({ length: Math.min(5, total - start + 1) }, (_, index) => start + index)
  }, [data])

  const search = (event: FormEvent) => {
    event.preventDefault()
    setPage(1)
    setAppliedKeyword(keyword.trim())
  }

  return (
    <main className="my-page">
      <section className="my-kpi-section" aria-labelledby="my-page-title">
        <div className="my-page-heading"><div><p className="eyebrow">MY ACTIVITY</p><h1 id="my-page-title">마이페이지</h1></div><p>나의 게시판 활동을 한눈에 확인해 보세요.</p></div>
        <div className="my-kpi-grid">
          {kpiItems.map((item, index) => <article className={`my-kpi-card kpi-${index + 1}`} key={item.key}><div><span>{String(index + 1).padStart(2, '0')}</span><p>{item.label}</p></div><strong>{(data?.stats[item.key] ?? 0).toLocaleString('ko-KR')}<small>건</small></strong><p>{item.description}</p></article>)}
        </div>
      </section>

      <section className="my-private-section" aria-labelledby="private-post-title">
        <div className="my-private-header"><div><p className="eyebrow">PRIVATE POSTS</p><h2 id="private-post-title">나의 비밀글</h2></div><p>총 <strong>{data?.total ?? 0}</strong>건</p></div>
        <form className="my-private-search" onSubmit={search}>
          <label className="sr-only" htmlFor="my-private-keyword">비밀글 제목 검색</label>
          <input id="my-private-keyword" value={keyword} onChange={(event) => setKeyword(event.target.value)} maxLength={100} placeholder="비밀글 제목으로 검색" />
          <button>검색</button>
        </form>
        {error && <p className="board-alert error" role="alert">{error}</p>}
        <div className="my-private-list">
          <div className="my-private-list-head"><span>번호</span><span>제목</span><span>좋아요</span><span>조회수</span><span>작성일</span></div>
          {loading ? <p className="my-private-state">비밀글을 불러오는 중입니다.</p> : !data?.privatePosts.length ? <p className="my-private-state">조건에 맞는 비밀글이 없습니다.</p> : data.privatePosts.map((post, index) => (
            <article className="my-private-row" key={post.id}>
              <span>{data.total - ((data.page - 1) * data.pageSize + index)}</span>
              <Link to={`/board/${post.id}`}><span className="secret-badge">비밀</span>{post.title}</Link>
              <span>♥ {post.like_count}</span><span>{post.view_count}</span><time>{formatDate(post.created_at)}</time>
            </article>
          ))}
        </div>
        <nav className="pagination my-pagination" aria-label="나의 비밀글 페이지">
          <button onClick={() => setPage(1)} disabled={(data?.page ?? 1) === 1} aria-label="첫 페이지">«</button>
          <button onClick={() => setPage(Math.max(1, page - 1))} disabled={(data?.page ?? 1) === 1} aria-label="이전 페이지">‹</button>
          {pages.map((number) => <button key={number} className={number === data?.page ? 'active' : ''} onClick={() => setPage(number)} aria-current={number === data?.page ? 'page' : undefined}>{number}</button>)}
          <button onClick={() => setPage(Math.min(data?.totalPages ?? 1, page + 1))} disabled={(data?.page ?? 1) === (data?.totalPages ?? 1)} aria-label="다음 페이지">›</button>
          <button onClick={() => setPage(data?.totalPages ?? 1)} disabled={(data?.page ?? 1) === (data?.totalPages ?? 1)} aria-label="마지막 페이지">»</button>
        </nav>
      </section>
    </main>
  )
}
