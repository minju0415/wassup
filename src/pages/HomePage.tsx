import { FormEvent, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

export function HomePage() {
  const [question, setQuestion] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [answer, setAnswer] = useState('')
  const [asking, setAsking] = useState(false)
  const [askError, setAskError] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const submitQuestion = async (event: FormEvent) => {
    event.preventDefault()
    if (!question.trim() && !file) return
    if (file && file.size > 10 * 1024 * 1024) { setAskError('첨부 파일은 10MB 이하만 사용할 수 있습니다.'); return }
    setAsking(true); setAskError(''); setAnswer('')
    const body = new FormData()
    body.append('question', question.trim())
    if (file) body.append('file', file)
    try {
      const { data, error } = await supabase.functions.invoke<{ answer?: string; error?: string }>('ask-gemini', { body })
      if (error) throw error
      if (!data?.answer) throw new Error(data?.error ?? 'AI 답변을 받지 못했습니다.')
      setAnswer(data.answer)
    } catch (error) {
      setAskError(error instanceof Error ? error.message : '질문 처리 중 오류가 발생했습니다.')
    } finally { setAsking(false) }
  }

  return (
    <main className="home-grid">
      <section className="request-panel">
        <div className="welcome-copy"><p className="eyebrow">WELCOME</p><h1>안녕하세요,<br /><em>회원님!</em></h1><p>오늘은 AI에게 무엇을 요청할까요?</p></div>
        <form className="question-form" onSubmit={submitQuestion}>
          <label htmlFor="question">질문 내용</label>
          <textarea id="question" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="궁금한 내용이나 요청할 작업을 자세히 입력해 주세요." rows={6} />
          <label>참고 파일</label>
          <div className={`drop-zone ${isDragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setIsDragging(true) }} onDragLeave={() => setIsDragging(false)} onDrop={(event) => { event.preventDefault(); setIsDragging(false); setFile(event.dataTransfer.files[0] ?? null) }}>
            <input ref={fileInputRef} type="file" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            <div className="upload-icon">↑</div>
            {file ? <p><strong>{file.name}</strong><small>{(file.size / 1024).toFixed(1)} KB</small></p> : <p>파일을 이곳에 끌어다 놓거나<br /><button type="button" onClick={() => fileInputRef.current?.click()}>파일 선택</button></p>}
          </div>
          {askError && <p className="ask-error" role="alert">{askError}</p>}
          <button className="ask-button" type="submit" disabled={asking || (!question.trim() && !file)}>{asking ? '답변 생성 중...' : '질문하기'} <span>→</span></button>
        </form>
      </section>
      <section className="answer-panel">
        <div className="answer-heading"><span>✦</span><h2>AI 대답:</h2></div>
        {asking ? <div className="empty-answer"><div className="answer-loader" /><p>Gemini가 답변을 작성하고 있습니다.</p></div> : answer ? <div className="answer-content">{answer}</div> : <div className="empty-answer"><div>✦</div><p>질문을 입력하면<br />AI의 답변이 이곳에 표시됩니다.</p></div>}
      </section>
    </main>
  )
}
