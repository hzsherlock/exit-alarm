import {
  $apiBaseUrl,
  getWalletAuthToken,
  setWalletAuthToken,
  setWalletSeekerPro,
} from './store'
import type {
  AlertEvent,
  AlertRules,
  ExitQuoteResponse,
  PortfolioResponse,
  RadarResponse,
  SeekerVerifyResult,
  TokenDetailResponse,
} from './types'

const BASE58_MINT_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const COMMON_QUOTE_MINTS = new Set([
  'So11111111111111111111111111111111111111112',
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  '11111111111111111111111111111111',
])

export function isValidSolanaAddressClient(address: string | null | undefined): boolean {
  if (!address) return false
  return BASE58_MINT_REGEX.test(address.trim())
}

export function extractSolanaMintFromText(rawText: string | null | undefined): string | null {
  if (!rawText) return null
  const text = rawText.trim()
  if (!text) return null
  if (BASE58_MINT_REGEX.test(text)) return text

  const directPatterns = [
    /(?:pump\.fun\/(?:coin\/)?|solscan\.io\/token\/|birdeye\.so\/token\/|rugcheck\.xyz\/tokens\/)([1-9A-HJ-NP-Za-km-z]{32,44})/i,
    /dexscreener\.com\/solana\/([1-9A-HJ-NP-Za-km-z]{32,44})/i,
    /jup\.ag\/swap\/[A-Za-z0-9]+-([1-9A-HJ-NP-Za-km-z]{32,44})/i,
    /[?&](?:inputMint|outputMint|mint|token)=([1-9A-HJ-NP-Za-km-z]{32,44})/i,
  ]
  for (const pat of directPatterns) {
    const m = pat.exec(text)
    if (m?.[1] && !COMMON_QUOTE_MINTS.has(m[1])) {
      return m[1]
    }
  }

  const matches = text.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/g) ?? []
  const nonQuote = matches.find((candidate) => !COMMON_QUOTE_MINTS.has(candidate))
  return nonQuote ?? matches[0] ?? null
}

function getBaseUrl(): string {
  return $apiBaseUrl.get().replace(/\/+$/, '')
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${getBaseUrl()}${path}`
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 15_000)

  let res: Response
  try {
    res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Request timed out after 15s (${url})`)
    }
    throw err
  } finally {
    clearTimeout(timeoutId)
  }

  const text = await res.text()
  let parsed: unknown = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = null
  }

  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error: unknown }).error)
        : `API HTTP ${res.status} (${url})`
    throw new Error(errMsg)
  }

  return parsed as T
}

export function fetchDemoWatchlistPortfolio(): Promise<PortfolioResponse> {
  return apiJson<PortfolioResponse>('/portfolio?demo=true')
}

export function fetchWalletPortfolioViaWorker(
  owner: string,
  cluster?: string,
): Promise<PortfolioResponse> {
  const qs = `owner=${encodeURIComponent(owner)}${cluster ? `&cluster=${encodeURIComponent(cluster)}` : ''}`
  return apiJson<PortfolioResponse>(`/portfolio?${qs}`)
}

export function analyzeWalletPortfolio(params: {
  owner: string
  solBalance: number
  tokens: {
    mint: string
    rawBalance: string
    uiBalance: number
    decimals: number
    programType: 'spl-token' | 'token-2022'
  }[]
}): Promise<PortfolioResponse> {
  return apiJson<PortfolioResponse>('/portfolio/analyze', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export function fetchTokenDetail(mint: string): Promise<TokenDetailResponse> {
  return apiJson<TokenDetailResponse>(`/token/${encodeURIComponent(mint)}`)
}

function buildOwnerAuthHeaders(owner: string): Record<string, string> | undefined {
  if (!owner || owner === 'demo-watchlist') return undefined
  const token = getWalletAuthToken(owner)
  return token ? { Authorization: `Bearer ${token}` } : undefined
}

export function registerAlertRules(params: {
  owner: string
  expoPushToken?: string
  rules: AlertRules
}): Promise<{ ok: boolean; isSeekerPro?: boolean; maxWatchedMints?: number; readOnlyDemo?: boolean }> {
  return apiJson<{ ok: boolean; isSeekerPro?: boolean; maxWatchedMints?: number; readOnlyDemo?: boolean }>(
    '/register',
    {
      method: 'POST',
      headers: buildOwnerAuthHeaders(params.owner),
      body: JSON.stringify(params),
    },
  )
}

export function fetchServerAlerts(owner: string): Promise<{
  owner: string
  rules: AlertRules
  expoPushRegistered: boolean
  alerts: AlertEvent[]
  attribution: string
}> {
  return apiJson(`/alerts?owner=${encodeURIComponent(owner)}`, {
    headers: buildOwnerAuthHeaders(owner),
  })
}

export function triggerServerBackgroundAlert(params: {
  owner: string
  mint?: string
  symbol?: string
  riskScore?: number
  priceUsd?: number
  reason?: string
}): Promise<{
  ok: boolean
  alert: AlertEvent
  queuedForBackgroundWorker: boolean
  expoPushSent: boolean
}> {
  return apiJson('/alerts/trigger-test', {
    method: 'POST',
    headers: buildOwnerAuthHeaders(params.owner),
    body: JSON.stringify(params),
  })
}

export function fetchExitQuote(params: {
  inputMint: string
  amount: string
  owner?: string
  slippageBps?: number
  dryRun?: boolean
  turbo?: boolean
}): Promise<ExitQuoteResponse> {
  return apiJson<ExitQuoteResponse>('/quote', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export function requestSiwsNonce(): Promise<{
  chainId: 'solana:mainnet'
  domain: string
  expirationTime: string
  issuedAt: string
  nonce: string
  statement: string
  uri: string
  version: '1'
}> {
  return apiJson('/seeker/nonce', { method: 'POST' })
}

export function verifySiwsSeeker(params: {
  address: string
  nonce: string
  signature: number[]
  signedMessage: number[]
}): Promise<SeekerVerifyResult> {
  return apiJson<SeekerVerifyResult>('/seeker/verify', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export async function authenticateWalletWithSiws(
  walletAddress: string,
  signIn: (input: {
    chainId?: string
    domain?: string
    expirationTime?: string
    issuedAt?: string
    nonce?: string
    statement?: string
    uri?: string
    version?: string
    address?: string
  }) => Promise<{ signature: Uint8Array; signedMessage: Uint8Array }>,
): Promise<SeekerVerifyResult> {
  const issued = await requestSiwsNonce()
  const output = await signIn({
    ...issued,
    address: walletAddress,
  })
  const verified = await verifySiwsSeeker({
    address: walletAddress,
    nonce: issued.nonce,
    signature: Array.from(output.signature),
    signedMessage: Array.from(output.signedMessage),
  })
  setWalletSeekerPro(walletAddress, verified.isSeekerPro)
  if (verified.sessionToken) {
    setWalletAuthToken(walletAddress, verified.sessionToken)
  }
  return verified
}

export function fetchThreatRadar(): Promise<RadarResponse> {
  return apiJson<RadarResponse>('/radar')
}

export function checkWorkerHealth(): Promise<{
  status: string
  dataSource: string
  attribution: string
}> {
  return apiJson('/health')
}
