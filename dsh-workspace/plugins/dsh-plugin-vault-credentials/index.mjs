import { CredentialProvider } from '@deepseek-ai/dsh-credentials'
import { maskSecret, readVaultConfig } from '../../lib/vault.mjs'

/**
 * Cordis CredentialProvider reading KernelStudio's encrypted `data/.llm_vault.json`
 * dynamically per request in memory (zero plaintext written to disk or logged).
 */
class VaultCredentialProvider extends CredentialProvider {
  constructor(ctx) {
    super(ctx)
    this._records = new Map()
  }

  async resolve(ref) {
    const refName = String(ref)
    if (refName === 'DEEPSEEK_API_KEY' || refName === 'LLM_API_KEY') {
      const cfg = readVaultConfig()
      if (cfg.hasKey && cfg.apiKey) {
        return { value: cfg.apiKey, source: cfg.source === 'llm_vault' ? 'file' : 'env' }
      }
    }
    const envVal = String(process.env[refName] || '').trim()
    if (envVal) {
      return { value: envVal, source: 'env' }
    }
    return undefined
  }

  async describe(ref) {
    const refName = String(ref)
    if (refName === 'DEEPSEEK_API_KEY' || refName === 'LLM_API_KEY') {
      const cfg = readVaultConfig()
      if (cfg.hasKey) {
        return {
          configured: true,
          source: cfg.source === 'llm_vault' ? 'file' : 'env',
          writable: false,
          masked: cfg.maskedKey,
        }
      }
    }
    const envVal = String(process.env[refName] || '').trim()
    if (envVal) {
      return {
        configured: true,
        source: 'env',
        writable: false,
        masked: maskSecret(envVal),
      }
    }
    return { configured: false, writable: false }
  }

  async set() {
    throw new Error('Vault credentials are managed by KernelStudio Settings')
  }

  async unset() {
    throw new Error('Vault credentials are managed by KernelStudio Settings')
  }

  async readRecord(key) {
    return this._records.get(String(key))
  }

  async describeRecord(key) {
    const rec = this._records.get(String(key))
    if (!rec) return { configured: false, writable: true }
    return { configured: true, kind: rec.kind, writable: true }
  }

  async listRecords() {
    return [...this._records.entries()].map(([key, rec]) => ({ key, kind: rec.kind }))
  }

  async modifyRecord(key, mutate) {
    const k = String(key)
    const current = this._records.get(k)
    const next = await mutate(current)
    if (next === undefined) return current
    this._records.set(k, next)
    return next
  }

  async deleteRecord(key) {
    this._records.delete(String(key))
  }
}

export const name = 'kernelstudio-vault-credentials'

export function apply(ctx) {
  ctx.plugin(VaultCredentialProvider)
}
