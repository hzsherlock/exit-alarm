import { getPrimarySkrDomain, getSkrDomains } from '@solana-mobile/skr-domain'
import { getSeekerGenesisTokens } from '@solana-mobile/skr-genesis-token'
import { address, createSolanaRpc, getBase58Encoder } from '@solana/kit'
import { verifySignIn } from '@solana/wallet-standard-util'
import { DEFAULT_MAINNET_RPC_URL, isValidSolanaAddress } from './solana'
import { type Env, SKR_MINT } from './types'

export interface SiwsNoncePayload {
  chainId: 'solana:mainnet'
  domain: string
  expirationTime: string
  issuedAt: string
  nonce: string
  statement: string
  uri: string
  version: '1'
}

export interface WalletSession {
  owner: string
  expiresAt: string
}

const SESSION_TTL_SECONDS = 86_400 * 7
const MAX_MEM_ENTRIES = 250
const MEM_SIWS_NONCES = new Map<string, { payload: SiwsNoncePayload; expiresAt: number }>()
const MEM_SEEKER_VERIFIED = new Map<string, { sgtMints: string[]; verifiedAt: string }>()
const MEM_SKR_REVERSE = new Map<string, { domain: string | null; expiresAt: number }>()
const MEM_SESSIONS = new Map<string, { owner: string; expiresAtMs: number }>()

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.has(key)) {
    map.delete(key)
  } else if (map.size >= MAX_MEM_ENTRIES) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  map.set(key, value)
}

async function safeKvGetText(env: Env, key: string): Promise<string | null> {
  if (!env.ALARM_KV) return null
  try {
    return await env.ALARM_KV.get(key)
  } catch {
    return null
  }
}

async function safeKvGetJson<T>(env: Env, key: string): Promise<T | null> {
  if (!env.ALARM_KV) return null
  try {
    return (await env.ALARM_KV.get(key, 'json')) as T | null
  } catch {
    return null
  }
}

async function safeKvPut(
  env: Env,
  key: string,
  value: string,
  expirationTtl?: number,
): Promise<boolean> {
  if (!env.ALARM_KV) return false
  try {
    await env.ALARM_KV.put(key, value, expirationTtl ? { expirationTtl } : undefined)
    return true
  } catch {
    return false
  }
}

async function safeKvDelete(env: Env, key: string): Promise<void> {
  if (!env.ALARM_KV) return
  try {
    await env.ALARM_KV.delete(key)
  } catch {
    // Non-fatal KV delete error
  }
}

export async function issueSiwsNonce(env: Env): Promise<SiwsNoncePayload> {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  const nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  const issuedAt = new Date()
  const expiresAtMs = issuedAt.getTime() + 300_000

  const payload: SiwsNoncePayload = {
    chainId: 'solana:mainnet',
    domain: env.SIWS_DOMAIN || 'exit-alarm.app',
    expirationTime: new Date(expiresAtMs).toISOString(),
    issuedAt: issuedAt.toISOString(),
    nonce,
    statement: 'Sign in to Exit Alarm to authenticate wallet alerts and verify Seeker Genesis Token ownership.',
    uri: env.SIWS_URI || 'https://exit-alarm.app',
    version: '1',
  }

  setBoundedMap(MEM_SIWS_NONCES, nonce, { payload, expiresAt: expiresAtMs })
  await safeKvPut(env, `siws:${nonce}`, JSON.stringify(payload), 300)
  return payload
}

export async function issueSessionToken(
  env: Env,
  owner: string,
): Promise<{ sessionToken: string; expiresAt: string }> {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  const sessionToken = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  const expiresAtMs = Date.now() + SESSION_TTL_SECONDS * 1000
  const expiresAt = new Date(expiresAtMs).toISOString()

  setBoundedMap(MEM_SESSIONS, sessionToken, { owner, expiresAtMs })
  await safeKvPut(
    env,
    `session:${sessionToken}`,
    JSON.stringify({ owner, expiresAt } satisfies WalletSession),
    SESSION_TTL_SECONDS,
  )
  return { sessionToken, expiresAt }
}

export async function verifySessionToken(
  env: Env,
  authHeader: string | undefined | null,
): Promise<{ owner: string } | null> {
  if (!authHeader) return null
  const match = /^Bearer\s+([0-9a-f]{64})$/i.exec(authHeader.trim())
  if (!match) return null
  const token = match[1].toLowerCase()

  const mem = MEM_SESSIONS.get(token)
  if (mem) {
    if (Date.now() < mem.expiresAtMs) {
      return { owner: mem.owner }
    }
    MEM_SESSIONS.delete(token)
    return null
  }

  const kv = await safeKvGetJson<WalletSession>(env, `session:${token}`)
  if (!kv?.owner || !kv.expiresAt) return null
  const expMs = Date.parse(kv.expiresAt)
  if (!Number.isFinite(expMs) || expMs <= Date.now()) {
    await safeKvDelete(env, `session:${token}`)
    return null
  }
  setBoundedMap(MEM_SESSIONS, token, { owner: kv.owner, expiresAtMs: expMs })
  return { owner: kv.owner }
}

export async function verifySeekerOwnership(
  env: Env,
  body: {
    address: string
    nonce: string
    signature: number[]
    signedMessage: number[]
  },
): Promise<{
  verified: boolean
  isSeekerPro: boolean
  sgtMints: string[]
  address: string
  sessionToken?: string
  expiresAt?: string
  reason?: string
}> {
  if (!isValidSolanaAddress(body.address)) {
    throw new Error('Malformed Solana address.')
  }
  if (!Array.isArray(body.signature) || body.signature.length !== 64) {
    throw new Error('Malformed signature: expected 64 bytes.')
  }
  if (!Array.isArray(body.signedMessage) || body.signedMessage.length === 0) {
    throw new Error('Malformed signedMessage.')
  }

  let issued: SiwsNoncePayload | null = await safeKvGetJson<SiwsNoncePayload>(
    env,
    `siws:${body.nonce}`,
  )
  if (issued) {
    await safeKvDelete(env, `siws:${body.nonce}`)
    MEM_SIWS_NONCES.delete(body.nonce)
  } else {
    const memEntry = MEM_SIWS_NONCES.get(body.nonce)
    MEM_SIWS_NONCES.delete(body.nonce)
    if (memEntry && Date.now() < memEntry.expiresAt) {
      issued = memEntry.payload
    }
  }

  if (!issued) {
    throw new Error('Invalid, reused, or expired SIWS nonce.')
  }

  const publicKey = new Uint8Array(getBase58Encoder().encode(body.address))
  if (publicKey.length !== 32) {
    throw new Error('Invalid base58 public key length.')
  }

  const sigOk = verifySignIn(
    { ...issued, address: body.address },
    {
      account: { address: body.address, chains: [], features: [], publicKey },
      signature: new Uint8Array(body.signature),
      signedMessage: new Uint8Array(body.signedMessage),
    },
  )

  if (!sigOk) {
    return {
      verified: false,
      isSeekerPro: false,
      sgtMints: [],
      address: body.address,
      reason: 'SIWS signature verification failed.',
    }
  }

  const rpc = createSolanaRpc(env.SOLANA_RPC_URL || DEFAULT_MAINNET_RPC_URL)
  let sgtMints: string[] = []
  try {
    const tokens = await getSeekerGenesisTokens(rpc, address(body.address))
    sgtMints = tokens.map((t) => String(t.mint))
  } catch {
    sgtMints = []
  }

  if (sgtMints.length > 0) {
    const verifiedRecord = { sgtMints, verifiedAt: new Date().toISOString() }
    setBoundedMap(MEM_SEEKER_VERIFIED, body.address, verifiedRecord)
    await safeKvPut(
      env,
      `seeker:verified:${body.address}`,
      JSON.stringify(verifiedRecord),
      86_400 * 7,
    )
  }

  const { sessionToken, expiresAt } = await issueSessionToken(env, body.address)

  return {
    verified: true,
    isSeekerPro: sgtMints.length > 0,
    sgtMints,
    address: body.address,
    sessionToken,
    expiresAt,
  }
}

export async function hasVerifiedSeekerPro(env: Env, owner: string): Promise<boolean> {
  if (!isValidSolanaAddress(owner)) return false
  const mem = MEM_SEEKER_VERIFIED.get(owner)
  if (mem && mem.sgtMints.length > 0) return true
  const kv = await safeKvGetJson<{ sgtMints?: string[] }>(env, `seeker:verified:${owner}`)
  return Boolean(kv?.sgtMints && kv.sgtMints.length > 0)
}

export async function fetchSeekerProfile(
  env: Env,
  owner: string,
): Promise<{
  owner: string
  skrDomain: string | null
  skrBalance: number
  hasVerifiedSgt: boolean
  sgtMints: string[]
}> {
  const rpcUrl = env.SOLANA_RPC_URL || DEFAULT_MAINNET_RPC_URL
  const rpc = createSolanaRpc(rpcUrl)
  const walletAddr = address(owner)

  // Check cached reverse .skr lookup first (1h cache per seeker-domains skill)
  let skrDomain: string | null = null
  const domainCacheKey = `skr:reverse:${owner}`
  let cacheHit = false

  const memDomain = MEM_SKR_REVERSE.get(owner)
  if (memDomain && Date.now() < memDomain.expiresAt) {
    skrDomain = memDomain.domain
    cacheHit = true
  } else {
    const cached = await safeKvGetText(env, domainCacheKey)
    if (cached !== null) {
      skrDomain = cached === '__NONE__' ? null : cached
      setBoundedMap(MEM_SKR_REVERSE, owner, { domain: skrDomain, expiresAt: Date.now() + 3_600_000 })
      cacheHit = true
    }
  }

  if (!cacheHit) {
    try {
      const primary = await getPrimarySkrDomain(rpc, walletAddr)
      if (primary) {
        skrDomain = primary
      } else {
        const owned = await getSkrDomains(rpc, walletAddr)
        skrDomain = owned[0] ?? null
      }
      setBoundedMap(MEM_SKR_REVERSE, owner, { domain: skrDomain, expiresAt: Date.now() + 3_600_000 })
      await safeKvPut(env, domainCacheKey, skrDomain ?? '__NONE__', 3600)
    } catch {
      // Degrade cleanly to null domain so UI always falls back to truncated address
      skrDomain = null
    }
  }

  // Check SKR balance via RPC
  let skrBalance = 0
  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getTokenAccountsByOwner',
        params: [owner, { mint: SKR_MINT }, { encoding: 'jsonParsed', commitment: 'confirmed' }],
      }),
    })
    if (res.ok) {
      const json = (await res.json()) as {
        result?: {
          value?: Array<{
            account?: { data?: { parsed?: { info?: { tokenAmount?: { uiAmount?: number } } } } }
          }>
        }
      }
      for (const acc of json.result?.value ?? []) {
        skrBalance += acc.account?.data?.parsed?.info?.tokenAmount?.uiAmount ?? 0
      }
    }
  } catch {
    skrBalance = 0
  }

  // Read verified SGT status from server-side verified store (never trust client booleans)
  let hasVerifiedSgt = false
  let sgtMints: string[] = []
  const verified =
    (await safeKvGetJson<{ sgtMints?: string[] }>(env, `seeker:verified:${owner}`)) ??
    MEM_SEEKER_VERIFIED.get(owner) ??
    null
  if (verified?.sgtMints && verified.sgtMints.length > 0) {
    hasVerifiedSgt = true
    sgtMints = verified.sgtMints
  }

  return {
    owner,
    skrDomain,
    skrBalance,
    hasVerifiedSgt,
    sgtMints,
  }
}
