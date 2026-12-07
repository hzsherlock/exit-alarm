import { $apiBaseUrl } from './store'
import type {
  AlertEvent,
  AlertRules,
  ExitQuoteResponse,
  PortfolioResponse,
  RadarResponse,
  SeekerVerifyResult,
  TokenDetailResponse,
} from './types'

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

export function registerAlertRules(params: {
  owner: string
  expoPushToken?: string
  rules: AlertRules
}): Promise<{ ok: boolean }> {
  return apiJson<{ ok: boolean }>('/register', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export function fetchServerAlerts(owner: string): Promise<{
  owner: string
  rules: AlertRules
  expoPushRegistered: boolean
  alerts: AlertEvent[]
  attribution: string
}> {
  return apiJson(`/alerts?owner=${encodeURIComponent(owner)}`)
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
    body: JSON.stringify(params),
  })
}

export function fetchExitQuote(params: {
  inputMint: string
  amount: string
  owner?: string
  slippageBps?: number
  dryRun?: boolean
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
