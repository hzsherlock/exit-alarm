import { getPrimarySkrDomain, getSkrDomains } from '@solana-mobile/skr-domain'
import { getSeekerGenesisTokens } from '@solana-mobile/skr-genesis-token'
import { address, createSolanaRpc, getBase58Encoder } from '@solana/kit'
import { verifySignIn } from '@solana/wallet-standard-util'
import { isValidSolanaAddress } from './solana'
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

export async function issueSiwsNonce(env: Env): Promise<SiwsNoncePayload> {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  const nonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  const issuedAt = new Date()

  const payload: SiwsNoncePayload = {
    chainId: 'solana:mainnet',
    domain: env.SIWS_DOMAIN || 'exit-alarm.app',
    expirationTime: new Date(issuedAt.getTime() + 300_000).toISOString(),
    issuedAt: issuedAt.toISOString(),
    nonce,
    statement: 'Sign in to Exit Alarm to verify Seeker Genesis Token ownership.',
    uri: env.SIWS_URI || 'https://exit-alarm.app',
    version: '1',
  }

  if (env.ALARM_KV) {
    await env.ALARM_KV.put(`siws:${nonce}`, JSON.stringify(payload), { expirationTtl: 300 })
  }
  return payload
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

  let issued: SiwsNoncePayload | null = null
  if (env.ALARM_KV) {
    const raw = await env.ALARM_KV.get(`siws:${body.nonce}`, 'json')
    if (raw) {
      issued = raw as SiwsNoncePayload
      await env.ALARM_KV.delete(`siws:${body.nonce}`)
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

  const rpc = createSolanaRpc(env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com')
  const tokens = await getSeekerGenesisTokens(rpc, address(body.address))
  const sgtMints = tokens.map((t) => String(t.mint))

  if (env.ALARM_KV && sgtMints.length > 0) {
    await env.ALARM_KV.put(
      `seeker:verified:${body.address}`,
      JSON.stringify({ sgtMints, verifiedAt: new Date().toISOString() }),
      { expirationTtl: 86_400 * 7 },
    )
  }

  return {
    verified: true,
    isSeekerPro: sgtMints.length > 0,
    sgtMints,
    address: body.address,
  }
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
  const rpcUrl = env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com'
  const rpc = createSolanaRpc(rpcUrl)
  const walletAddr = address(owner)

  // Check cached reverse .skr lookup first (1h cache per seeker-domains skill)
  let skrDomain: string | null = null
  const domainCacheKey = `skr:reverse:${owner}`
  let cacheHit = false

  if (env.ALARM_KV) {
    const cached = await env.ALARM_KV.get(domainCacheKey)
    if (cached !== null) {
      skrDomain = cached === '__NONE__' ? null : cached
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
      if (env.ALARM_KV) {
        await env.ALARM_KV.put(domainCacheKey, skrDomain ?? '__NONE__', { expirationTtl: 3600 })
      }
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
  if (env.ALARM_KV) {
    const verified = (await env.ALARM_KV.get(`seeker:verified:${owner}`, 'json')) as {
      sgtMints?: string[]
    } | null
    if (verified?.sgtMints && verified.sgtMints.length > 0) {
      hasVerifiedSgt = true
      sgtMints = verified.sgtMints
    }
  }

  return {
    owner,
    skrDomain,
    skrBalance,
    hasVerifiedSgt,
    sgtMints,
  }
}
