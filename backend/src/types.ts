export const ATTRIBUTION_TEXT = 'Data by CoinGecko API'
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const WSOL_MINT = 'So11111111111111111111111111111111111111112'
export const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'

export const DEMO_BASE_MINTS = [
  {
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    fallbackSymbol: 'BONK',
    demoBalance: 12_500_000,
  },
  {
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    fallbackSymbol: 'WIF',
    demoBalance: 85,
  },
  {
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    fallbackSymbol: 'JUP',
    demoBalance: 140,
  },
  {
    mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
    fallbackSymbol: 'POPCAT',
    demoBalance: 220,
  },
] as const

export interface RateLimiterBinding {
  limit: (options: { key: string }) => Promise<{ success: boolean }>
}

export interface Env {
  ALARM_KV?: KVNamespace
  RATE_LIMITER?: RateLimiterBinding
  COINGECKO_API_KEY?: string
  COINGECKO_BASE_URL: string
  COINGECKO_API_HEADER: string
  GECKOTERMINAL_BASE_URL: string
  SOLANA_RPC_URL: string
  JUPITER_API_BASE: string
  SIWS_DOMAIN: string
  SIWS_URI: string
  ANDROID_PACKAGE_NAME?: string
  ANDROID_CERT_SHA256?: string
}

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'

export interface RiskFactor {
  id: string
  label: string
  points: number
  severity: 'info' | 'warning' | 'danger'
  explanation: string
}

export interface RiskMetrics {
  mintAuthorityActive: boolean | null
  freezeAuthorityActive: boolean | null
  top10HolderPct: number | null
  liquidityUsd: number | null
  poolAgeHours: number | null
  sellBuyRatio1h: number | null
  buys1h?: number | null
  sells1h?: number | null
  priceChange1hPct: number | null
  gtScore: number | null
  gtVerified?: boolean | null
  isHoneypot: string | null
  developerHoldingPct: number | null
  bagVsDepthPct?: number | null
  estHaircutPct?: number | null
  lpRemoved24hUsd?: number | null
  lpRemovals24hCount?: number | null
  deployerPulledLiquidity?: boolean | null
  permanentDelegateActive?: boolean | null
  transferHookActive?: boolean | null
  transferFeeBps?: number | null
  defaultAccountFrozen?: boolean | null
  nonTransferable?: boolean | null
  topSingleWhalePct?: number | null
}

export interface ExitRealityEstimate {
  spotValueUsd: number
  sellSideDepthUsd: number
  estRealizableUsd: number
  estHaircutPct: number
  bagVsDepthPct: number
}

export interface LiquidityRemovalSummary {
  supported: boolean
  coverageNote: string
  removals24hCount: number
  removed24hUsd: number
  deployerPulledLiquidity: boolean
  latestRemovalTx: string | null
  latestRemovalAt: string | null
  latestRemovalSender?: string | null
}

export interface Token2022TrapReport {
  program: 'spl-token' | 'token-2022' | 'unknown'
  permanentDelegate: string | null
  transferHookProgram: string | null
  transferFeeBps: number | null
  defaultAccountFrozen: boolean
  nonTransferable: boolean
  rpcMintAuthority: string | null
  rpcFreezeAuthority: string | null
}

export interface RiskAssessment {
  score: number
  level: RiskLevel
  summary: string
  factors: RiskFactor[]
  metrics: RiskMetrics
}

export interface PoolSummary {
  address: string
  name: string
  dex: string
  reserveUsd: number
  priceUsd: number
  priceChange5mPct: number | null
  priceChange1hPct: number | null
  priceChange24hPct: number | null
  volume24hUsd: number
  buys1h: number
  sells1h: number
  poolCreatedAt: string | null
  poolAgeHours: number | null
}

export interface TokenHolding {
  mint: string
  symbol: string
  name: string
  imageUrl: string | null
  decimals: number
  rawBalance: string
  uiBalance: number
  priceUsd: number
  usdValue: number
  priceChange1hPct: number | null
  priceChange24hPct: number | null
  liquidityUsd: number
  volume24hUsd: number
  topPoolAddress: string | null
  programType: 'spl-token' | 'token-2022' | 'demo-watchlist'
  exitReality: ExitRealityEstimate
  risk: RiskAssessment
}

export interface PortfolioResponse {
  owner: string
  mode: 'wallet' | 'demo-watchlist'
  isEmptyWallet: boolean
  solBalance: number
  solPriceUsd: number
  totalUsdValue: number
  totalRealizableUsd: number
  criticalCount: number
  highestRiskScore: number
  highestRiskMint: string | null
  tokens: TokenHolding[]
  source: 'coingecko-pro' | 'geckoterminal-keyless'
  attribution: string
  updatedAt: string
}

export interface OhlcvCandle {
  timestamp: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface RecentTrade {
  txHash: string
  kind: 'buy' | 'sell'
  volumeUsd: number
  priceUsd: number
  timestamp: string
}

export interface TokenDetailResponse {
  mint: string
  symbol: string
  name: string
  imageUrl: string | null
  decimals: number
  priceUsd: number
  marketCapUsd: number | null
  fdvUsd: number | null
  liquidityUsd: number
  volume24hUsd: number
  priceChange1hPct: number | null
  priceChange24hPct: number | null
  holdersCount: number | null
  holderDistribution: {
    top10: number | null
    next10: number | null
    next20: number | null
    rest: number | null
  }
  security: {
    mintAuthority: string
    freezeAuthority: string
    isHoneypot: string
    gtScore: number | null
    gtVerified: boolean
    developerAddress: string | null
    developerHoldingPct: number | null
  }
  risk: RiskAssessment
  liquidityEvents: LiquidityRemovalSummary
  token2022: Token2022TrapReport
  topSingleWhalePct: number | null
  topPools: PoolSummary[]
  ohlcv: OhlcvCandle[]
  recentTrades: RecentTrade[]
  source: 'coingecko-pro' | 'geckoterminal-keyless'
  attribution: string
  updatedAt: string
}

export interface AlertRules {
  enabled: boolean
  maxRiskScore: number
  liquidityDropPct: number
  priceDrop1hPct: number
  topHolderDropPct: number
  priceThresholds?: Record<string, number>
  mutedMints?: string[]
  watchedMints?: string[]
}

export interface DeviceRegistration {
  owner: string
  expoPushToken?: string
  rules: AlertRules
  updatedAt: string
}

export interface TokenSnapshot {
  mint: string
  symbol: string
  priceUsd: number
  liquidityUsd: number
  top10HolderPct: number | null
  riskScore: number
  capturedAt: string
  lastAlertAtByKind?: Record<string, { at: string; riskScore: number }>
}

export interface AlertEvent {
  id: string
  owner: string
  mint: string
  symbol: string
  severity: 'warning' | 'critical'
  title: string
  body: string
  reason: string
  riskScore: number
  priceUsd: number
  liquidityUsd: number
  triggeredAt: string
  attribution: string
}
