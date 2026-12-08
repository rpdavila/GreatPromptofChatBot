import type { ApiError } from '../shared/api'

// The stand-in always answers, but the real gateway is reached over the
// network, and a dropped connection or a page that is not JSON rejects the
// promise instead of answering with an ApiError. Without this the screen waits
// on "Sending..." for good.
export const NO_ANSWER: ApiError = {
  ok: false,
  code: 'upstream_unavailable',
  message: 'The gateway did not answer. Check your connection and try again.',
}

export async function callGateway<T>(call: () => Promise<T>): Promise<T | ApiError> {
  try {
    return await call()
  } catch {
    return NO_ANSWER
  }
}
