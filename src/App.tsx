import { FormEvent, lazy, Suspense, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from './components/AppLayout'
import { supabase } from './lib/supabase'
import { BoardDetailPage, BoardFormPage, BoardListPage } from './pages/BoardPages'
import { HomePage } from './pages/HomePage'
import { MyPage } from './pages/MyPage'

const ChargingStationMapPage = lazy(() => import('./pages/ChargingStationMapPage').then((module) => ({ default: module.ChargingStationMapPage })))

type Mode = 'login' | 'signup'
type Notice = { kind: 'success' | 'error'; text: string } | null

const authErrorMessage = (message: string) => {
  if (message.includes('Invalid login credentials')) return '이메일 또는 비밀번호가 올바르지 않습니다.'
  if (message.includes('User already registered')) return '이미 가입된 이메일입니다.'
  if (message.includes('Password should be')) return '비밀번호는 6자 이상이어야 합니다.'
  if (message.includes('Email not confirmed')) return '이메일 인증을 완료해 주세요.'
  if (message.includes('rate limit')) return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.'
  return message
}

function AuthenticatedApp({ session, onSignOut, signingOut }: { session: Session; onSignOut: () => void; signingOut: boolean }) {
  return (
    <BrowserRouter>
      <AppLayout session={session} onSignOut={onSignOut} signingOut={signingOut}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/board" element={<BoardListPage userId={session.user.id} />} />
          <Route path="/board/new" element={<BoardFormPage mode="create" userId={session.user.id} />} />
          <Route path="/board/:id" element={<BoardDetailPage userId={session.user.id} />} />
          <Route path="/board/:id/edit" element={<BoardFormPage mode="edit" userId={session.user.id} />} />
          <Route path="/charging-stations" element={<Suspense fallback={<main className="station-page-loading">지도 데이터를 준비하고 있습니다.</main>}><ChargingStationMapPage /></Suspense>} />
          <Route path="/mypage" element={<MyPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppLayout>
    </BrowserRouter>
  )
}

export default function App() {
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(false)
  const [checkingSession, setCheckingSession] = useState(true)
  const [notice, setNotice] = useState<Notice>(null)

  useEffect(() => {
    let active = true
    supabase.auth.getSession().then(({ data }) => { if (active) { setSession(data.session); setCheckingSession(false) } })
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => { setSession(nextSession); setCheckingSession(false) })
    return () => { active = false; data.subscription.unsubscribe() }
  }, [])

  const changeMode = (nextMode: Mode) => { setMode(nextMode); setPassword(''); setPasswordConfirm(''); setNotice(null) }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setNotice(null)
    if (mode === 'signup' && password !== passwordConfirm) { setNotice({ kind: 'error', text: '비밀번호가 서로 일치하지 않습니다.' }); return }
    setLoading(true)
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: window.location.origin } })
        if (error) throw error
        if (!data.session) { setNotice({ kind: 'success', text: '인증 메일을 보냈습니다. 이메일의 링크를 눌러 가입을 완료해 주세요.' }); setPassword(''); setPasswordConfirm('') }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw error
      }
    } catch (error) {
      setNotice({ kind: 'error', text: authErrorMessage(error instanceof Error ? error.message : '처리 중 문제가 발생했습니다.') })
    } finally { setLoading(false) }
  }

  const handleSignOut = async () => { setLoading(true); const { error } = await supabase.auth.signOut(); if (error) setNotice({ kind: 'error', text: authErrorMessage(error.message) }); setLoading(false) }

  if (checkingSession) return <main className="shell"><div className="loader" aria-label="로그인 상태 확인 중" /></main>
  if (session) return <AuthenticatedApp session={session} onSignOut={handleSignOut} signingOut={loading} />

  return (
    <main className="shell">
      <section className="card">
        <div className="heading"><div className="brand-mark">S</div><p className="eyebrow">START HERE</p><h1>{mode === 'login' ? '다시 만나 반가워요' : '새 계정을 만들어 보세요'}</h1><p className="subtext">{mode === 'login' ? '계정에 로그인하고 서비스를 계속 이용하세요.' : '이메일과 비밀번호만으로 간단히 시작할 수 있어요.'}</p></div>
        <div className="tabs" role="tablist" aria-label="인증 방식"><button role="tab" aria-selected={mode === 'login'} onClick={() => changeMode('login')}>로그인</button><button role="tab" aria-selected={mode === 'signup'} onClick={() => changeMode('signup')}>회원가입</button></div>
        <form className="auth-form" onSubmit={handleSubmit}>
          <label htmlFor="email">이메일</label><input id="email" type="email" autoComplete="email" placeholder="name@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
          <label htmlFor="password">비밀번호</label><input id="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="6자 이상 입력해 주세요" minLength={6} value={password} onChange={(event) => setPassword(event.target.value)} required />
          {mode === 'signup' && <><label htmlFor="password-confirm">비밀번호 확인</label><input id="password-confirm" type="password" autoComplete="new-password" placeholder="비밀번호를 다시 입력해 주세요" minLength={6} value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} required /></>}
          {notice && <p className={`notice ${notice.kind}`} role="alert">{notice.text}</p>}
          <button className="primary-button" disabled={loading}>{loading ? '처리 중...' : mode === 'login' ? '로그인' : '회원가입'}</button>
        </form>
        <p className="switch-copy">{mode === 'login' ? '아직 계정이 없으신가요?' : '이미 계정이 있으신가요?'}{' '}<button type="button" onClick={() => changeMode(mode === 'login' ? 'signup' : 'login')}>{mode === 'login' ? '회원가입' : '로그인'}</button></p>
      </section>
    </main>
  )
}
