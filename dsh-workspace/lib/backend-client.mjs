/**
 * Lightweight HTTP client for calling the local FastAPI backend from DSH plugins.
 */

export function getBackendBaseUrl() {
  return (process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')
}

export async function backendRequest(method, apiPath, { body, query, signal } = {}) {
  const base = getBackendBaseUrl()
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`
  const url = new URL(`${base}${cleanPath}`)
  if (query && typeof query === 'object') {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v))
      }
    }
  }

  const headers = {
    Accept: 'application/json',
  }
  let encodedBody
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    encodedBody = JSON.stringify(body)
  }

  const resp = await fetch(url, {
    method,
    headers,
    body: encodedBody,
    signal,
  })

  const text = await resp.text()
  let parsed = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = { raw: text }
  }

  if (!resp.ok) {
    const detail = parsed?.detail || parsed?.message || text || resp.statusText
    const err = new Error(`Backend HTTP ${resp.status}: ${detail}`)
    err.status = resp.status
    err.payload = parsed
    throw err
  }

  return parsed
}
