# wassup

React + Supabase 기반의 서버리스 웹 애플리케이션입니다.

React, TypeScript, Vite와 Supabase Auth로 만든 서버리스 이메일 회원가입/로그인 앱입니다.

## 실행 방법

1. Supabase에서 프로젝트를 생성합니다.
2. 프로젝트의 **Connect** 화면에서 Project URL과 Publishable key를 확인합니다.
3. `.env.example`을 `.env.local`로 복사하고 실제 값을 입력합니다.

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your-key
```

4. Supabase Dashboard의 **Authentication → URL Configuration**에서 Site URL을 개발 환경에서는 `http://localhost:5173`으로 지정하고 Redirect URLs에도 추가합니다.
5. 의존성을 설치하고 실행합니다.

```bash
npm install
npm run dev
```

호스팅된 Supabase 프로젝트는 기본적으로 이메일 인증이 켜져 있습니다. 개발 중 즉시 로그인되게 하려면 Authentication 설정에서 이메일 확인을 끌 수 있지만, 운영 환경에서는 이메일 인증을 유지하는 것을 권장합니다.

브라우저에는 Publishable key만 사용해야 합니다. Secret key나 `service_role` key는 절대로 `VITE_` 환경변수에 넣지 마세요.

## Gemini Edge Function

AI 질문은 API 키 노출을 막기 위해 `ask-gemini` Supabase Edge Function을 통해 `gemini-3.1-flash-lite`를 호출합니다.

1. Supabase Dashboard의 **Edge Functions → Secrets**에서 `GEMINI_API_KEY`를 등록합니다.
2. `supabase/functions/ask-gemini/index.ts`를 `ask-gemini`라는 이름으로 배포합니다.
3. 함수의 JWT 검증은 활성화 상태로 유지합니다. 로그인한 사용자만 호출할 수 있습니다.

CLI를 사용한다면 먼저 `supabase --help`, `supabase functions --help`로 설치된 버전의 명령을 확인한 뒤 secret 설정과 함수 배포를 진행하세요. Gemini 키를 `VITE_` 환경변수나 프런트엔드 코드에 넣으면 안 됩니다.
