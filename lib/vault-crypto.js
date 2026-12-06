/**
 * 秘密协议正文加密（archivum 实现 PROTOCOL.md 第 1/2 节的 passphrase 档）。
 *
 * 密文格式（与 PROTOCOL.md 一致，换密钥来源不影响读取）：
 *   { alg: 'aes-256-gcm', kdf: 'scrypt', salt, iv, tag, ct }
 * salt/iv/tag/ct 均为 base64。KDF 参数固定 scrypt(N=2^14, r=8, p=1)，输出 32 字节。
 *
 * provider 选择：
 *   'passphrase' —— 口令来自环境变量（默认 DSH_VAULT_PASSPHRASE），不落盘；
 *   'none'       —— 降级档，正文 {alg:'none', text} 明文存储，面板会标注。
 */

import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

const SCRYPT = { N: 1 << 14, r: 8, p: 1, keylen: 32 }

/** 从环境变量读口令；envName 缺省 DSH_VAULT_PASSPHRASE。 */
export function passphraseFromEnv(envName) {
  const name = String(envName ?? 'DSH_VAULT_PASSPHRASE').trim() || 'DSH_VAULT_PASSPHRASE'
  const value = String(process.env[name] ?? '')
  return value === '' ? undefined : value
}

/** 明文 → 密文 body。passphrase 为空抛错（调用方应先判档位）。 */
export function sealBody(text, passphrase) {
  const pass = String(passphrase ?? '')
  if (pass === '') throw new Error('vault passphrase 缺失，无法加密正文')
  const salt = randomBytes(16)
  const key = scryptSync(pass, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p })
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()])
  return { alg: 'aes-256-gcm', kdf: 'scrypt', salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ct: ct.toString('base64') }
}

/** body → 明文。明文档位原样返回；密文用口令解。 */
export function openBody(body, passphrase) {
  if (body === undefined || body === null) return ''
  if (typeof body === 'string') return body
  if (body.alg === 'none') return String(body.text ?? '')
  if (body.alg !== 'aes-256-gcm' || body.kdf !== 'scrypt') throw new Error('未知密文格式：' + String(body.alg))
  const pass = String(passphrase ?? '')
  if (pass === '') throw new Error('vault 已加密，需要设置 DSH_VAULT_PASSPHRASE 才能读取')
  const salt = Buffer.from(String(body.salt), 'base64')
  const key = scryptSync(pass, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p })
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(String(body.iv), 'base64'))
  decipher.setAuthTag(Buffer.from(String(body.tag), 'base64'))
  const plain = Buffer.concat([decipher.update(Buffer.from(String(body.ct), 'base64')), decipher.final()])
  return plain.toString('utf8')
}

/**
 * 按配置决定档位。explicit 为 config.vaultProvider：
 *   'auto'       → 有环境口令则 passphrase，否则 none
 *   'passphrase' → 必须有环境口令，否则抛错（fail fast，拒绝静默降级）
 *   'none'       → 明文档位
 */
export function resolveVaultCrypto(explicit, envName) {
  const wanted = String(explicit ?? 'auto').toLowerCase()
  const pass = passphraseFromEnv(envName)
  if (wanted === 'none') return { mode: 'none', passphrase: undefined, source: 'config' }
  if (wanted === 'passphrase') {
    if (pass === undefined) throw new Error(`vaultProvider=passphrase 但环境变量 ${String(envName ?? 'DSH_VAULT_PASSPHRASE')} 为空：拒绝静默降级为明文`)
    return { mode: 'passphrase', passphrase: pass, source: 'env' }
  }
  // auto
  if (pass !== undefined) return { mode: 'passphrase', passphrase: pass, source: 'env' }
  return { mode: 'none', passphrase: undefined, source: 'auto-none' }
}
