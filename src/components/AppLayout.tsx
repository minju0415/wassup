import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Link, NavLink } from 'react-router-dom'

type Props = {
  children: ReactNode
  session: Session
  onSignOut: () => void
  signingOut: boolean
}

export function AppLayout({ children, session, onSignOut, signingOut }: Props) {
  return (
    <div className="app-layout">
      <header className="topbar">
        <Link className="logo" to="/" aria-label="홈"><span>S</span><b>Smart AI</b></Link>
        <nav aria-label="주요 메뉴">
          <NavLink to="/" end>홈</NavLink>
          <NavLink to="/board">게시판</NavLink>
          <button type="button" disabled>대시보드</button>
          <NavLink to="/charging-stations">전국전동휠체어급속충전기 위치</NavLink>
          <NavLink to="/mypage">마이페이지</NavLink>
        </nav>
        <div className="account-area">
          <span title={session.user.email}>{session.user.email}</span>
          <button type="button" onClick={onSignOut} disabled={signingOut}>{signingOut ? '처리 중' : '로그아웃'}</button>
        </div>
      </header>
      {children}
    </div>
  )
}
