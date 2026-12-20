import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const WORKSPACE_ROOT = path.resolve(__dirname, '..')
export const REPO_ROOT = path.resolve(WORKSPACE_ROOT, '..')

/**
 * Resolve the encrypted vault & key paths matching backend/app/services/llm.py.
 * Supports KERNELSTUDIO_DATA_DIR or KERNELSTUDIO_DB_PATH override for isolated tests.
 */
export function resolveVaultPaths() {
  let baseDir = process.env.KERNELSTUDIO_DATA_DIR
  if (!baseDir && process.env.KERNELSTUDIO_DB_PATH) {
    baseDir = path.dirname(path.resolve(REPO_ROOT, process.env.KERNELSTUDIO_DB_PATH))
  }
  if (!baseDir) {
    baseDir = path.join(REPO_ROOT, 'data')
  }
  return {
    vaultPath: path.join(baseDir, '.llm_vault.json'),
    keyPath: path.join(baseDir, '.llm_vault.key'),
  }
}

function decodeBase64Url(str) {
  const normalized = String(str || '').trim().replace(/-/g, '+').replace(/_/g, '/')
  const padLen = (4 - (normalized.length % 4)) % 4
  return Buffer.from(normalized + '='.repeat(padLen), 'base64')
}

function keystream(keyBuf, nonceBuf, length) {
  const chunks = []
  let total = 0
  let counter = 0
  while (total < length) {
    const ctr = Buffer.alloc(4)
    ctr.writeUInt32BE(counter, 0)
    const block = crypto.createHmac('sha256', keyBuf).update(Buffer.concat([nonceBuf, ctr])).digest()
    chunks.push(block)
    total += block.length
    counter += 1
  }
  return Buffer.concat(chunks, total).subarray(0, length)
}

function decryptVaultBlob(blob, keyBuf) {
  if (!blob || typeof blob !== 'object') {
    throw new Error('Invalid vault blob')
  }
  const nonce = decodeBase64Url(blob.nonce)
  const ct = decodeBase64Url(blob.ct)
  const mac = decodeBase64Url(blob.mac)
  const expected = crypto.createHmac('sha256', keyBuf).update(Buffer.concat([nonce, ct])).digest()
  if (mac.length !== expected.length || !crypto.timingSafeEqual(mac, expected)) {
    throw new Error('Vault integrity check failed')
  }
  const ks = keystream(keyBuf, nonce, ct.length)
  const pt = Buffer.alloc(ct.length)
  for (let i = 0; i < ct.length; i += 1) {
    pt[i] = ct[i] ^ ks[i]
  }
  return pt.toString('utf8')
}

export function maskSecret(secret) {
  const s = String(secret || '').trim()
  if (!s) return ''
  if (s.length <= 8) return '*'.repeat(s.length)
  return `${s.slice(0, 4)}${'*'.repeat(s.length - 8)}${s.slice(-4)}`
}

export function resolveMessagesBaseUrl(provider, rawBaseUrl) {
  const override = (process.env.DEEPSEEK_MESSAGES_BASE_URL || process.env.DEEPSEEK_BASE_URL || '').trim()
  if (override) return override.replace(/\/+$/, '')

  const p = String(provider || 'deepseek').trim().toLowerCase()
  const raw = String(rawBaseUrl || '').trim().replace(/\/+$/, '')

  if (p === 'deepseek' || raw.includes('api.deepseek.com')) {
    return 'https://api.deepseek.com/anthropic'
  }
  if (p === 'anthropic' && raw) {
    return raw.replace(/\/v1\/messages$/i, '').replace(/\/messages$/i, '')
  }
  return 'https://api.deepseek.com/anthropic'
}

/**
 * Read encrypted LLM vault strictly in memory.
 * NEVER log or serialize the returned `apiKey` field!
 */
export function readVaultConfig() {
  const { vaultPath, keyPath } = resolveVaultPaths()

  if (fs.existsSync(vaultPath) && fs.existsSync(keyPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(vaultPath, 'utf8'))
      const rawKey = fs.readFileSync(keyPath, 'utf8').trim()
      const keyBuf = decodeBase64Url(rawKey)
      if (keyBuf.length === 32 && data?.secret) {
        const apiKey = decryptVaultBlob(data.secret, keyBuf).trim()
        if (apiKey) {
          const provider = String(data.provider || 'deepseek').trim() || 'deepseek'
          const baseUrl = String(data.base_url || 'https://api.deepseek.com/v1').trim()
          const modelName = String(data.model_name || 'deepseek-chat').trim() || 'deepseek-chat'
          return {
            hasKey: true,
            source: 'llm_vault',
            provider,
            baseUrl,
            messagesBaseUrl: resolveMessagesBaseUrl(provider, baseUrl),
            modelName,
            maskedKey: maskSecret(apiKey),
            apiKey,
          }
        }
      }
    } catch {
      // Never leak vault internals in error messages
    }
  }

  const envKey = String(process.env.DEEPSEEK_API_KEY || process.env.LLM_API_KEY || '').trim()
  if (envKey) {
    const provider = String(process.env.LLM_PROVIDER || 'deepseek').trim()
    const baseUrl = String(process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1').trim()
    const modelName = String(process.env.LLM_MODEL || 'deepseek-chat').trim()
    return {
      hasKey: true,
      source: 'env',
      provider,
      baseUrl,
      messagesBaseUrl: resolveMessagesBaseUrl(provider, baseUrl),
      modelName,
      maskedKey: maskSecret(envKey),
      apiKey: envKey,
    }
  }

  return {
    hasKey: false,
    source: 'none',
    provider: 'local',
    baseUrl: '',
    messagesBaseUrl: 'https://api.deepseek.com/anthropic',
    modelName: 'deepseek-chat',
    maskedKey: '',
    apiKey: '',
  }
}

/**
 * Safe public summary without any secret material.
 */
export function describeVaultConfig() {
  const cfg = readVaultConfig()
  return {
    has_key: cfg.hasKey,
    source: cfg.source,
    provider: cfg.provider,
    model_name: cfg.modelName,
    messages_base_url: cfg.messagesBaseUrl,
    api_key_masked: cfg.maskedKey,
  }
}
