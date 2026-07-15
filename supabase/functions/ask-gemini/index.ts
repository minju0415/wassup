const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const MAX_FILE_SIZE = 10 * 1024 * 1024

type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  error?: { message?: string }
}

const toBase64 = (bytes: Uint8Array) => {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const apiKey = Deno.env.get('GEMINI_API_KEY')
    if (!apiKey) throw new Error('GEMINI_API_KEY가 설정되지 않았습니다.')

    const form = await request.formData()
    const question = String(form.get('question') ?? '').trim()
    const attachment = form.get('file')

    if (!question && !(attachment instanceof File)) {
      return Response.json({ error: '질문 또는 파일을 입력해 주세요.' }, { status: 400, headers: corsHeaders })
    }

    const parts: Array<Record<string, unknown>> = []
    if (attachment instanceof File && attachment.size > 0) {
      if (attachment.size > MAX_FILE_SIZE) {
        return Response.json({ error: '첨부 파일은 10MB 이하여야 합니다.' }, { status: 413, headers: corsHeaders })
      }
      parts.push({
        inline_data: {
          mime_type: attachment.type || 'application/octet-stream',
          data: toBase64(new Uint8Array(await attachment.arrayBuffer())),
        },
      })
    }
    parts.push({ text: question || '이 첨부 파일의 내용을 분석하고 핵심을 한국어로 설명해 주세요.' })

    const geminiResponse = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          systemInstruction: { parts: [{ text: '사용자에게 정확하고 이해하기 쉬운 한국어로 답변하세요.' }] },
          generationConfig: { temperature: 0.7, maxOutputTokens: 4096 },
        }),
      },
    )

    const result = await geminiResponse.json() as GeminiResponse
    if (!geminiResponse.ok) {
      return Response.json({ error: result.error?.message ?? 'Gemini API 요청에 실패했습니다.' }, { status: geminiResponse.status, headers: corsHeaders })
    }

    const answer = result.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim()
    if (!answer) return Response.json({ error: 'Gemini가 답변을 생성하지 못했습니다.' }, { status: 502, headers: corsHeaders })

    return Response.json({ answer }, { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  } catch (error) {
    const message = error instanceof Error ? error.message : '서버에서 오류가 발생했습니다.'
    return Response.json({ error: message }, { status: 500, headers: corsHeaders })
  }
})
