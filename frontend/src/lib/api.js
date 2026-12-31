export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

export async function api(path, options = {}) {
  const isForm = options.body instanceof FormData
  const response = await fetch(path, {
    ...options,
    headers: { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...options.headers },
  })
  let data
  try {
    data = await response.json()
  } catch {
    data = {}
  }
  if (!response.ok) throw new ApiError(data.error || data.detail || 'Something went wrong. Please try again.', response.status)
  return data
}

export function friendlyError(error) {
  if (error instanceof ApiError) return typeof error.message === 'string' ? error.message : 'Please check your information and try again.'
  return 'We could not complete that request. Check your connection and try again.'
}
