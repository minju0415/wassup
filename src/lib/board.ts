import { supabase } from './supabase'

export async function invokeBoard<T>(body: FormData | Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('board', { body })
  if (error) {
    let message = error.message
    if ('context' in error && error.context instanceof Response) {
      const details = await error.context.clone().json().catch(() => null) as { error?: string } | null
      if (details?.error) message = details.error
    }
    throw new Error(message)
  }
  if (!data) throw new Error('서버 응답을 받지 못했습니다.')
  return data
}
