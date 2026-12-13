export const ATTRIBUTION_TEXT = 'Data by CoinGecko API'
export const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3'
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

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
  priceChange1hPct: number | null
  gtScore: number | null
  isHoneypot: string | null
  developerHoldingPct: number | null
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

export interface SavedExitReceipt {
  id: string
  mint: string
  symbol: string
  kind: 'mainnet-swap' | 'dry-run-sign' | 'devnet-memo' | 'batch-panic'
  signature: string
  explorerUrl: string | null
  outAmountUsdc: number
  createdAt: string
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
  exitReality?: ExitRealityEstimate
  risk: RiskAssessment
}

export interface PortfolioResponse {
  owner: string
  mode: 'wallet' | 'demo-watchlist'
  isEmptyWallet: boolean
  solBalance: number
  solPriceUsd: number
  totalUsdValue: number
  totalRealizableUsd?: number
  criticalCount?: number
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
  liquidityEvents?: LiquidityRemovalSummary
  token2022?: Token2022TrapReport
  topSingleWhalePct?: number | null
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
  mutedMints: string[]
  watchedMints: string[]
}

export interface RadarPoolItem {
  mint: string
  poolAddress: string
  symbol: string
  pairName: string
  dex: string
  priceUsd: number
  liquidityUsd: number
  volume24hUsd: number
  priceChange5mPct: number | null
  priceChange1hPct: number | null
  priceChange24hPct: number | null
  buys1h: number
  sells1h: number
  poolAgeHours: number | null
  category: 'new-pool' | 'trending'
  risk: RiskAssessment
}

export interface RadarResponse {
  newPools: RadarPoolItem[]
  trendingPools: RadarPoolItem[]
  source: 'coingecko-pro' | 'geckoterminal-keyless'
  attribution: string
  updatedAt: string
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

export interface ExitQuoteResponse {
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  outAmountUsdc: number
  priceImpactPct: number
  slippageBps: number
  routeLabels: string[]
  swapTransaction: string | null
  lastValidBlockHeight: number | null
  minContextSlot?: number | null
  assembledAtMs?: number
  dryRunOnly: boolean
  note?: string
  attribution: string
}

export interface SeekerVerifyResult {
  verified: boolean
  isSeekerPro: boolean
  sgtMints: string[]
  address: string
  sessionToken?: string
  expiresAt?: string
  reason?: string
}
