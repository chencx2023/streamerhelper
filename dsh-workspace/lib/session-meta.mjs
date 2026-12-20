/**
 * In-memory per-session workspace context (projectId, graphId, accountId, platform, cached creator memory).
 * Shared between HTTP bridge, canvas tools, creator-memory plugin, and hotspots plugin.
 */

const sessionBindings = new Map()

export function setSessionBinding(sessionId, patch = {}) {
  const key = String(sessionId || '')
  if (!key) return {}
  const prev = sessionBindings.get(key) || {}
  const next = { ...prev }
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) {
      next[k] = v
    }
  }
  sessionBindings.set(key, next)
  return next
}

export function getSessionBinding(sessionId) {
  const key = String(sessionId || '')
  return sessionBindings.get(key) || {}
}

export function copySessionBinding(fromSessionId, toSessionId, overrides = {}) {
  const prev = getSessionBinding(fromSessionId)
  return setSessionBinding(toSessionId, { ...prev, ...overrides })
}

export function deleteSessionBinding(sessionId) {
  sessionBindings.delete(String(sessionId || ''))
}
