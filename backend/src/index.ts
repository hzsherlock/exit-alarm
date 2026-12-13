import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import {
  appendAlertEvent,
  DEFAULT_ALERT_RULES,
  getAlertHistory,
  getDeviceRegistration,
  runScheduledMonitor,
  saveDeviceRegistration,
  sendExpoPushNotification,
} from './alerts'
import {
  fetchFreshHighRiskMints,
  fetchPoolLiquidityEvents,
  fetchPoolOhlcv,
  fetchPoolTrades,
  fetchSolanaRadarPools,
  fetchTokenInfo,
  fetchTokensMultiWithPools,
  fetchTokenTopHolders,
  resolveDataSource,
} from './coingecko'
import { getIconPngBytes } from './icon'
import { checkRateLimit } from './rate-limit'
import {
  buildTokenRiskMetrics,
  computeExitReality,
  computeRiskAssessment,
  uiAmountToRawAmountString,
} from './risk'
import {
  fetchSeekerProfile,
  hasVerifiedSeekerPro,
  issueSiwsNonce,
  verifySeekerOwnership,
  verifySessionToken,
} from './seeker'
import {
  DEFAULT_UNKNOWN_TRAP_REPORT,
  fetchJupiterExitQuote,
  fetchWalletHoldings,
  inspectMintAccountTraps,
  isValidSolanaAddress,
} from './solana'
import {
  type AlertRules,
  ATTRIBUTION_TEXT,
  DEMO_BASE_MINTS,
  type Env,
  type PortfolioResponse,
  type TokenDetailResponse,
  type TokenHolding,
  WSOL_MINT,
} from './types'

const app = new Hono<{ Bindings: Env }>()

app.use(
  '*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
  }),
)

export function normalizeCertSha256(raw: string | undefined): string | null {
  const trimmed = (raw ?? '').trim().toUpperCase()
  if (!trimmed) return null
  if (/^[0-9A-F]{64}$/.test(trimmed)) {
    return trimmed.match(/.{2}/g)!.join(':')
  }
  if (/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(trimmed)) {
    return trimmed
  }
  return null
}

app.get('/.well-known/assetlinks.json', (c) => {
  const pkg = (c.env.ANDROID_PACKAGE_NAME || 'com.exitalarm.app').trim()
  const sha256 = normalizeCertSha256(c.env.ANDROID_CERT_SHA256)
  if (!sha256) {
    return c.json([], 200, { 'Cache-Control': 'no-store' })
  }
  return c.json(
    [
      {
        relation: [
          'delegate_permission/common.handle_all_urls',
          'delegate_permission/common.use_as_origin',
        ],
        target: {
          namespace: 'android_app',
          package_name: pkg,
          sha256_cert_fingerprints: [sha256],
        },
      },
    ],
    200,
    { 'Cache-Control': 'public, max-age=300' },
  )
})

app.get('/icon.png', () => {
  const bytes = getIconPngBytes()
  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'public, max-age=86400',
    },
  })
})

app.get('/health', (c) => {
  const source = resolveDataSource(c.env)
  return c.json({
    status: 'ok',
    service: 'exit-alarm-api',
    dataSource: source.mode,
    attribution: ATTRIBUTION_TEXT,
    timestamp: new Date().toISOString(),
  })
})

const MAX_REGISTER_BODY_BYTES = 16_384
const TEST_TRIGGER_COOLDOWN_MS = 60_000
const MEM_TEST_TRIGGER_AT = new Map<string, number>()

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, value))
}

function sanitizeAlertRules(raw: unknown, maxWatchedMints: number): AlertRules {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}

  const rawWatched = r.watchedMints
  const watchedMints = Array.isArray(rawWatched)
    ? Array.from(
        new Set(
          rawWatched
            .filter((m): m is string => typeof m === 'string')
            .map((m) => m.trim())
            .filter(isValidSolanaAddress),
        ),
      ).slice(0, maxWatchedMints)
    : undefined

  const rawMuted = r.mutedMints
  const mutedMints = Array.isArray(rawMuted)
    ? Array.from(
        new Set(
          rawMuted
            .filter((m): m is string => typeof m === 'string')
            .map((m) => m.trim())
            .filter(isValidSolanaAddress),
        ),
      ).slice(0, maxWatchedMints)
    : undefined

  let priceThresholds: Record<string, number> | undefined
  if (r.priceThresholds && typeof r.priceThresholds === 'object' && !Array.isArray(r.priceThresholds)) {
    const entries = Object.entries(r.priceThresholds as Record<string, unknown>)
      .filter(
        ([mint, val]) =>
          isValidSolanaAddress(mint) &&
          typeof val === 'number' &&
          Number.isFinite(val) &&
          val > 0 &&
          val <= 1_000_000_000,
      )
      .slice(0, maxWatchedMints)
    priceThresholds = Object.fromEntries(entries) as Record<string, number>
  }

  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULT_ALERT_RULES.enabled,
    maxRiskScore: Math.round(clampFinite(r.maxRiskScore, 10, 100, DEFAULT_ALERT_RULES.maxRiskScore)),
    liquidityDropPct: Math.round(
      clampFinite(r.liquidityDropPct, 5, 95, DEFAULT_ALERT_RULES.liquidityDropPct),
    ),
    priceDrop1hPct: Math.round(
      clampFinite(r.priceDrop1hPct, 5, 95, DEFAULT_ALERT_RULES.priceDrop1hPct),
    ),
    topHolderDropPct: Math.round(
      clampFinite(r.topHolderDropPct, 1, 95, DEFAULT_ALERT_RULES.topHolderDropPct),
    ),
    ...(watchedMints !== undefined ? { watchedMints } : {}),
    ...(mutedMints !== undefined ? { mutedMints } : {}),
    ...(priceThresholds !== undefined ? { priceThresholds } : {}),
  }
}

function sanitizeExpoPushToken(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed.length > 200) return undefined
  if (!/^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(trimmed)) return undefined
  return trimmed
}

async function requireOwnerAuth(
  c: Context<{ Bindings: Env }>,
  owner: string,
): Promise<Response | null> {
  if (owner === 'demo-watchlist') return null
  const session = await verifySessionToken(c.env, c.req.header('Authorization'))
  if (!session) {
    return c.json({ error: 'Authentication required. Sign in with your wallet (SIWS) first.' }, 401)
  }
  if (session.owner !== owner) {
    return c.json({ error: 'Forbidden: session token does not match target wallet owner.' }, 403)
  }
  return null
}

app.get('/radar', async (c) => {
  if (!(await checkRateLimit(c, 'radar', 60))) {
    return c.json({ error: 'Too many requests. Please slow down.' }, 429)
  }
  const source = resolveDataSource(c.env)
  try {
    const { newPools, trendingPools } = await fetchSolanaRadarPools(c.env)
    const scoreItem = (item: (typeof newPools)[number]) => {
      const sellBuyRatio1h = item.buys1h > 0 ? item.sells1h / item.buys1h : null
      const risk = computeRiskAssessment({
        mintAuthorityActive: null,
        freezeAuthorityActive: null,
        top10HolderPct: null,
        liquidityUsd: item.liquidityUsd,
        poolAgeHours: item.poolAgeHours,
        sellBuyRatio1h,
        buys1h: item.buys1h,
        sells1h: item.sells1h,
        priceChange1hPct: item.priceChange1hPct,
        gtScore: null,
        gtVerified: item.category === 'new-pool' ? false : null,
        isHoneypot: null,
        developerHoldingPct: null,
      })
      return { ...item, risk }
    }

    const scoredNew = newPools.map(scoreItem).sort((a, b) => b.risk.score - a.risk.score)
    const scoredTrending = trendingPools.map(scoreItem).sort((a, b) => b.risk.score - a.risk.score)

    return c.json({
      newPools: scoredNew,
      trendingPools: scoredTrending,
      source: source.mode,
      attribution: ATTRIBUTION_TEXT,
      updatedAt: new Date().toISOString(),
    })
  } catch (err) {
    return c.json(
      {
        error: 'Failed to load Solana Threat Radar.',
        details: err instanceof Error ? err.message : String(err),
      },
      502,
    )
  }
})

async function buildEnrichedPortfolio(params: {
  env: Env
  owner: string
  mode: 'wallet' | 'demo-watchlist'
  isEmptyWallet: boolean
  solBalance: number
  seeds: Array<{
    mint: string
    rawBalance: string
    uiBalance: number
    decimals: number
    programType: 'spl-token' | 'token-2022' | 'demo-watchlist'
    fallbackSymbol?: string
  }>
}): Promise<PortfolioResponse> {
  const { env, owner, mode, isEmptyWallet, solBalance, seeds } = params
  const source = resolveDataSource(env)
  const mintsToFetch = Array.from(new Set([WSOL_MINT, ...seeds.map((s) => s.mint)]))
  const marketMap = await fetchTokensMultiWithPools(env, mintsToFetch)
  const solPriceUsd = marketMap.get(WSOL_MINT)?.priceUsd ?? 0

  // Enrich up to top 8 tokens with /info security data (KV-cached 5m)
  const infoTargets = seeds.slice(0, 8)
  const infoPairs = await Promise.all(
    infoTargets.map(async (s) => {
      const info = await fetchTokenInfo(env, s.mint).catch(() => null)
      return [s.mint, info] as const
    }),
  )
  const infoMap = new Map(infoPairs)

  const tokens: TokenHolding[] = seeds.map((seed) => {
    const market = marketMap.get(seed.mint)
    const info = infoMap.get(seed.mint) ?? null
    const topPool = market?.topPools[0] ?? null
    const priceUsd = market?.priceUsd ?? 0
    const usdValue = priceUsd * seed.uiBalance
    const liquidityUsd = topPool?.reserveUsd ?? market?.totalReserveUsd ?? 0

    const sellBuyRatio1h =
      topPool && topPool.buys1h > 0 ? topPool.sells1h / topPool.buys1h : null

    const exitReality = computeExitReality(seed.uiBalance, priceUsd, liquidityUsd)

    const risk = computeRiskAssessment({
      mintAuthorityActive: info ? info.mintAuthority === 'yes' : null,
      freezeAuthorityActive: info ? info.freezeAuthority === 'yes' : null,
      top10HolderPct: info?.top10Pct ?? null,
      liquidityUsd: market ? liquidityUsd : null,
      poolAgeHours: topPool?.poolAgeHours ?? null,
      sellBuyRatio1h,
      buys1h: topPool?.buys1h ?? null,
      sells1h: topPool?.sells1h ?? null,
      priceChange1hPct: topPool?.priceChange1hPct ?? null,
      gtScore: info?.gtScore ?? null,
      gtVerified: info ? info.gtVerified : null,
      isHoneypot: info?.isHoneypot ?? null,
      developerHoldingPct: info?.developerHoldingPct ?? null,
      bagVsDepthPct: exitReality.bagVsDepthPct,
      estHaircutPct: exitReality.estHaircutPct,
    })

    const decimals = market?.decimals ?? seed.decimals
    const rawBalance =
      seed.programType === 'demo-watchlist'
        ? uiAmountToRawAmountString(seed.uiBalance, decimals)
        : seed.rawBalance

    return {
      mint: seed.mint,
      symbol: market?.symbol ?? info?.symbol ?? seed.fallbackSymbol ?? seed.mint.slice(0, 6),
      name: market?.name ?? info?.name ?? seed.fallbackSymbol ?? 'Unknown SPL Token',
      imageUrl: market?.imageUrl ?? info?.imageUrl ?? null,
      decimals,
      rawBalance,
      uiBalance: seed.uiBalance,
      priceUsd,
      usdValue,
      priceChange1hPct: topPool?.priceChange1hPct ?? null,
      priceChange24hPct: topPool?.priceChange24hPct ?? null,
      liquidityUsd,
      volume24hUsd: market?.volume24hUsd ?? topPool?.volume24hUsd ?? 0,
      topPoolAddress: topPool?.address ?? null,
      programType: seed.programType,
      exitReality,
      risk,
    }
  })

  tokens.sort((a, b) => b.risk.score - a.risk.score || b.usdValue - a.usdValue)

  const solValueUsd = solBalance * solPriceUsd
  const totalUsdValue =
    solValueUsd +
    tokens.reduce((sum, t) => sum + (Number.isFinite(t.usdValue) ? t.usdValue : 0), 0)
  const totalRealizableUsd =
    solValueUsd +
    tokens.reduce(
      (sum, t) => sum + (Number.isFinite(t.exitReality.estRealizableUsd) ? t.exitReality.estRealizableUsd : 0),
      0,
    )
  const criticalCount = tokens.filter((t) => t.risk.score >= 70).length
  const highestRiskToken = tokens[0] ?? null

  return {
    owner: owner || 'demo-watchlist',
    mode,
    isEmptyWallet,
    solBalance,
    solPriceUsd,
    totalUsdValue,
    totalRealizableUsd,
    criticalCount,
    highestRiskScore: highestRiskToken?.risk.score ?? 0,
    highestRiskMint: highestRiskToken?.mint ?? null,
    tokens,
    source: source.mode,
    attribution: ATTRIBUTION_TEXT,
    updatedAt: new Date().toISOString(),
  }
}

app.post('/portfolio/analyze', async (c) => {
  if (!(await checkRateLimit(c, 'portfolio', 60))) {
    return c.json({ error: 'Too many requests. Please slow down.' }, 429)
  }
  const body = (await c.req.json().catch(() => null)) as {
    owner?: string
    solBalance?: number
    tokens?: Array<{
      mint: string
      rawBalance: string
      uiBalance: number
      decimals: number
      programType?: 'spl-token' | 'token-2022' | 'demo-watchlist'
    }>
  } | null

  if (!body?.owner || !isValidSolanaAddress(body.owner)) {
    return c.json({ error: 'Valid owner public key is required.' }, 400)
  }

  const seeds = (body.tokens ?? [])
    .filter((t) => isValidSolanaAddress(t.mint) && Number(t.uiBalance) > 0)
    .slice(0, 30)
    .map((t) => ({
      mint: t.mint,
      rawBalance: String(t.rawBalance || '0'),
      uiBalance: Number(t.uiBalance),
      decimals: Number(t.decimals ?? 6),
      programType: (t.programType ?? 'spl-token') as 'spl-token' | 'token-2022' | 'demo-watchlist',
    }))

  try {
    const response = await buildEnrichedPortfolio({
      env: c.env,
      owner: body.owner,
      mode: 'wallet',
      isEmptyWallet: seeds.length === 0,
      solBalance: Number(body.solBalance ?? 0),
      seeds,
    })
    return c.json(response)
  } catch (err) {
    return c.json(
      {
        error: 'Failed to analyze portfolio with CoinGecko/GeckoTerminal data.',
        details: err instanceof Error ? err.message : String(err),
      },
      502,
    )
  }
})

app.get('/portfolio', async (c) => {
  if (!(await checkRateLimit(c, 'portfolio', 60))) {
    return c.json({ error: 'Too many requests. Please slow down.' }, 429)
  }
  const owner = (c.req.query('owner') ?? '').trim()
  const cluster = (c.req.query('cluster') ?? '').trim()
  const demoFlag = c.req.query('demo') === 'true'
  const customMintsParam = (c.req.query('mints') ?? '').trim()

  if (!demoFlag && !customMintsParam && !isValidSolanaAddress(owner)) {
    return c.json({ error: 'Valid Solana owner public key is required (or pass demo=true).' }, 400)
  }

  let solBalance = 0
  let isEmptyWallet = false
  let mode: 'wallet' | 'demo-watchlist' = demoFlag ? 'demo-watchlist' : 'wallet'

  interface HoldingSeed {
    mint: string
    rawBalance: string
    uiBalance: number
    decimals: number
    programType: 'spl-token' | 'token-2022' | 'demo-watchlist'
    fallbackSymbol?: string
  }

  let seeds: HoldingSeed[] = []

  if (customMintsParam) {
    mode = 'demo-watchlist'
    const mints = customMintsParam
      .split(',')
      .map((m) => m.trim())
      .filter(isValidSolanaAddress)
      .slice(0, 20)
    seeds = mints.map((mint) => ({
      mint,
      rawBalance: '1000000000',
      uiBalance: 1000,
      decimals: 6,
      programType: 'demo-watchlist',
    }))
  } else if (demoFlag) {
    mode = 'demo-watchlist'
    solBalance = 1.42
    seeds = DEMO_BASE_MINTS.map((item) => ({
      mint: item.mint,
      rawBalance: uiAmountToRawAmountString(item.demoBalance, 6),
      uiBalance: item.demoBalance,
      decimals: 6,
      programType: 'demo-watchlist',
      fallbackSymbol: item.fallbackSymbol,
    }))
    // Add 2 LIVE high-risk fresh Solana pools ranked by danger signals from CoinGecko/GeckoTerminal
    const freshList = await fetchFreshHighRiskMints(c.env, 2)
    for (const fresh of freshList) {
      if (!seeds.some((s) => s.mint === fresh.mint)) {
        seeds.push({
          mint: fresh.mint,
          rawBalance: uiAmountToRawAmountString(fresh.demoBalance, 6),
          uiBalance: fresh.demoBalance,
          decimals: 6,
          programType: 'demo-watchlist',
          fallbackSymbol: fresh.symbol,
        })
      }
    }
  } else {
    try {
      const holdings = await fetchWalletHoldings(c.env, owner, cluster)
      solBalance = holdings.solBalance
      seeds = holdings.tokens
      isEmptyWallet = seeds.length === 0
    } catch (err) {
      console.error(JSON.stringify({ event: 'rpc_holdings_error', owner, error: String(err) }))
      return c.json(
        {
          error: 'Failed to read wallet token accounts from Solana RPC.',
          details: err instanceof Error ? err.message : String(err),
          rpcFallbackSuggested: true,
        },
        503,
      )
    }
  }

  try {
    const response = await buildEnrichedPortfolio({
      env: c.env,
      owner,
      mode,
      isEmptyWallet,
      solBalance,
      seeds,
    })
    return c.json(response)
  } catch (err) {
    console.error(JSON.stringify({ event: 'coingecko_multi_error', error: String(err) }))
    return c.json(
      {
        error: 'Failed to fetch live onchain market data from CoinGecko/GeckoTerminal.',
        details: err instanceof Error ? err.message : String(err),
      },
      502,
    )
  }
})

app.get('/token/:mint', async (c) => {
  if (!(await checkRateLimit(c, 'token', 60))) {
    return c.json({ error: 'Too many requests. Please slow down.' }, 429)
  }
  const mint = c.req.param('mint').trim()
  if (!isValidSolanaAddress(mint)) {
    return c.json({ error: 'Invalid Solana token mint address.' }, 400)
  }

  const source = resolveDataSource(c.env)

  try {
    const [marketMap, info] = await Promise.all([
      fetchTokensMultiWithPools(c.env, [mint]),
      fetchTokenInfo(c.env, mint).catch(() => null),
    ])

    const market = marketMap.get(mint)
    if (!market && !info) {
      return c.json({ error: 'Token not found on Solana DEX pools.' }, 404)
    }

    const topPools = market?.topPools ?? []
    const primaryPool = topPools[0] ?? null

    const [ohlcv, recentTrades, liquidityEvents, topHolders, token2022] = await Promise.all([
      primaryPool ? fetchPoolOhlcv(c.env, primaryPool.address, 'hour', 24).catch(() => []) : Promise.resolve([]),
      primaryPool ? fetchPoolTrades(c.env, primaryPool.address, 12).catch(() => []) : Promise.resolve([]),
      primaryPool
        ? fetchPoolLiquidityEvents(c.env, primaryPool.address, {
            dex: primaryPool.dex,
            developerAddress: info?.developerAddress ?? null,
          })
        : fetchPoolLiquidityEvents(c.env, ''),
      fetchTokenTopHolders(c.env, mint).catch(() => null),
      inspectMintAccountTraps(c.env, mint).catch(() => ({ ...DEFAULT_UNKNOWN_TRAP_REPORT })),
    ])

    const liquidityUsd = primaryPool?.reserveUsd ?? market?.totalReserveUsd ?? 0

    const risk = computeRiskAssessment(
      buildTokenRiskMetrics({
        liquidityUsd,
        primaryPool,
        info,
        token2022,
        liquidityEvents,
        topSingleWhalePct: topHolders?.topSingleWhalePct ?? null,
      }),
    )

    const detail: TokenDetailResponse = {
      mint,
      symbol: market?.symbol ?? info?.symbol ?? mint.slice(0, 6),
      name: market?.name ?? info?.name ?? 'Unknown SPL Token',
      imageUrl: market?.imageUrl ?? info?.imageUrl ?? null,
      decimals: market?.decimals ?? 6,
      priceUsd: market?.priceUsd ?? primaryPool?.priceUsd ?? 0,
      marketCapUsd: market?.marketCapUsd ?? null,
      fdvUsd: market?.fdvUsd ?? null,
      liquidityUsd,
      volume24hUsd: market?.volume24hUsd ?? primaryPool?.volume24hUsd ?? 0,
      priceChange1hPct: primaryPool?.priceChange1hPct ?? null,
      priceChange24hPct: primaryPool?.priceChange24hPct ?? null,
      holdersCount: info?.holdersCount ?? null,
      holderDistribution: {
        top10: info?.top10Pct ?? null,
        next10: info?.next10Pct ?? null,
        next20: info?.next20Pct ?? null,
        rest: info?.restPct ?? null,
      },
      security: {
        mintAuthority: info?.mintAuthority ?? 'unknown',
        freezeAuthority: info?.freezeAuthority ?? 'unknown',
        isHoneypot: info?.isHoneypot ?? 'unknown',
        gtScore: info?.gtScore ?? null,
        gtVerified: info?.gtVerified ?? false,
        developerAddress: info?.developerAddress ?? null,
        developerHoldingPct: info?.developerHoldingPct ?? null,
      },
      risk,
      liquidityEvents,
      token2022,
      topSingleWhalePct: topHolders?.topSingleWhalePct ?? null,
      topPools,
      ohlcv,
      recentTrades,
      source: source.mode,
      attribution: ATTRIBUTION_TEXT,
      updatedAt: new Date().toISOString(),
    }

    return c.json(detail)
  } catch (err) {
    console.error(JSON.stringify({ event: 'token_detail_error', mint, error: String(err) }))
    return c.json(
      {
        error: 'Failed to load token risk report.',
        details: err instanceof Error ? err.message : String(err),
      },
      502,
    )
  }
})

app.post('/register', async (c) => {
  const contentLength = Number(c.req.header('content-length') ?? '0')
  if (Number.isFinite(contentLength) && contentLength > MAX_REGISTER_BODY_BYTES) {
    return c.json({ error: 'Request payload too large (max 16 KB).' }, 413)
  }

  const rawText = await c.req.text().catch(() => '')
  if (rawText.length > MAX_REGISTER_BODY_BYTES) {
    return c.json({ error: 'Request payload too large (max 16 KB).' }, 413)
  }

  type RegisterRequestBody = {
    owner?: unknown
    expoPushToken?: unknown
    rules?: unknown
  }
  let body: RegisterRequestBody | null = null
  try {
    body = rawText ? (JSON.parse(rawText) as RegisterRequestBody) : null
  } catch {
    body = null
  }

  const owner = typeof body?.owner === 'string' ? body.owner.trim() : ''
  if (owner === 'demo-watchlist') {
    const demoRules = sanitizeAlertRules(body?.rules, 5)
    return c.json({
      ok: true,
      readOnlyDemo: true,
      isSeekerPro: false,
      maxWatchedMints: 5,
      registration: {
        owner: 'demo-watchlist',
        rules: demoRules,
        updatedAt: new Date().toISOString(),
      },
      attribution: ATTRIBUTION_TEXT,
    })
  }

  if (!owner || !isValidSolanaAddress(owner)) {
    return c.json({ error: 'Valid owner Solana public key is required.' }, 400)
  }

  const authError = await requireOwnerAuth(c, owner)
  if (authError) return authError

  const isSeekerPro = await hasVerifiedSeekerPro(c.env, owner)
  const maxWatchedMints = isSeekerPro ? 30 : 5
  const rules = sanitizeAlertRules(body?.rules, maxWatchedMints)
  const expoPushToken = sanitizeExpoPushToken(body?.expoPushToken)

  const saved = await saveDeviceRegistration(c.env, {
    owner,
    ...(expoPushToken ? { expoPushToken } : {}),
    rules,
    updatedAt: new Date().toISOString(),
  })

  return c.json({
    ok: true,
    isSeekerPro,
    maxWatchedMints,
    registration: saved,
    attribution: ATTRIBUTION_TEXT,
  })
})

app.get('/alerts', async (c) => {
  const owner = (c.req.query('owner') ?? '').trim()
  if (owner !== 'demo-watchlist' && !isValidSolanaAddress(owner)) {
    return c.json({ error: 'Valid owner query parameter is required.' }, 400)
  }

  const authError = await requireOwnerAuth(c, owner)
  if (authError) return authError

  const [registration, history] = await Promise.all([
    getDeviceRegistration(c.env, owner),
    getAlertHistory(c.env, owner),
  ])

  return c.json({
    owner,
    rules: registration?.rules ?? DEFAULT_ALERT_RULES,
    expoPushRegistered: Boolean(registration?.expoPushToken),
    alerts: history,
    attribution: ATTRIBUTION_TEXT,
  })
})

app.post('/alerts/trigger-test', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    owner?: string
    mint?: string
    symbol?: string
    riskScore?: number
    priceUsd?: number
    reason?: string
  } | null

  const owner = (body?.owner ?? '').trim()
  if (owner !== 'demo-watchlist' && !isValidSolanaAddress(owner)) {
    return c.json({ error: 'Valid owner public key or demo-watchlist is required.' }, 400)
  }

  const authError = await requireOwnerAuth(c, owner)
  if (authError) return authError

  const rawMint = (body?.mint ?? '').trim()
  const mint = isValidSolanaAddress(rawMint) ? rawMint : DEMO_BASE_MINTS[0].mint
  const isDemo = owner === 'demo-watchlist'

  if (!isDemo) {
    const now = Date.now()
    const prevMem = MEM_TEST_TRIGGER_AT.get(owner) ?? 0
    if (now - prevMem < TEST_TRIGGER_COOLDOWN_MS) {
      return c.json({ error: 'Test alert cooldown active (max 1 per minute per wallet).' }, 429)
    }
    const kvThrottle = c.env.ALARM_KV
      ? await c.env.ALARM_KV.get(`test-rl:${owner}`).catch(() => null)
      : null
    if (kvThrottle) {
      return c.json({ error: 'Test alert cooldown active (max 1 per minute per wallet).' }, 429)
    }
    MEM_TEST_TRIGGER_AT.set(owner, now)
    if (c.env.ALARM_KV) {
      await c.env.ALARM_KV.put(`test-rl:${owner}`, '1', { expirationTtl: 60 }).catch(() => undefined)
    }
  }

  const symbol = isDemo
    ? String(body?.symbol ?? 'HIGH-RISK')
        .replace(/[^A-Za-z0-9_-]/g, '')
        .slice(0, 12) || 'HIGH-RISK'
    : 'TEST'
  const riskScore = isDemo
    ? Math.max(1, Math.min(100, Math.round(Number(body?.riskScore ?? 92))))
    : 90
  const priceUsd =
    isDemo && Number.isFinite(Number(body?.priceUsd)) && Number(body?.priceUsd) >= 0
      ? Number(body?.priceUsd)
      : 0
  const reason = isDemo
    ? 'Simulated liquidity drop & sell pressure test alert'
    : '[TEST] User-initiated background alarm verification'
  const title = isDemo
    ? `RUG ALARM [TEST]: ${symbol} (${riskScore}/100)`
    : '[TEST] Exit Alarm Background Check'

  const event = {
    id: `srv-${Date.now()}-${mint.slice(0, 6)}`,
    owner,
    mint,
    symbol,
    severity: 'critical' as const,
    title,
    body: `${reason}. Tap to verify Exit flow. (${ATTRIBUTION_TEXT})`,
    reason,
    riskScore,
    priceUsd,
    liquidityUsd: 0,
    triggeredAt: new Date().toISOString(),
    attribution: ATTRIBUTION_TEXT,
  }

  await appendAlertEvent(c.env, owner, event)
  const reg = await getDeviceRegistration(c.env, owner)
  let expoPushSent = false
  if (reg?.expoPushToken) {
    const pushRes = await sendExpoPushNotification(reg.expoPushToken, event).catch(() => ({ sent: false }))
    expoPushSent = pushRes.sent
  }

  return c.json({
    ok: true,
    alert: event,
    queuedForBackgroundWorker: true,
    expoPushSent,
    attribution: ATTRIBUTION_TEXT,
  })
})

app.post('/quote', async (c) => {
  if (!(await checkRateLimit(c, 'quote', 20))) {
    return c.json({ error: 'Too many quote requests. Please wait a moment.' }, 429)
  }
  const body = (await c.req.json().catch(() => null)) as {
    inputMint?: string
    outputMint?: string
    amount?: string
    owner?: string
    slippageBps?: number
    dryRun?: boolean
    turbo?: boolean
  } | null

  if (!body?.inputMint || !isValidSolanaAddress(body.inputMint)) {
    return c.json({ error: 'Valid inputMint is required.' }, 400)
  }
  if (!body.amount || !/^\d+$/.test(String(body.amount)) || BigInt(body.amount) <= 0n) {
    return c.json({ error: 'Positive integer raw token amount is required.' }, 400)
  }

  try {
    const result = await fetchJupiterExitQuote(c.env, {
      inputMint: body.inputMint,
      outputMint: body.outputMint,
      amount: String(body.amount),
      owner: body.owner,
      slippageBps: body.slippageBps,
      dryRun: body.dryRun,
      turbo: Boolean(body.turbo),
    })

    return c.json({
      ...result,
      attribution: ATTRIBUTION_TEXT,
    })
  } catch (err) {
    return c.json(
      {
        error: err instanceof Error ? err.message : 'Jupiter quote failed.',
        dryRunRecommended: true,
      },
      502,
    )
  }
})

// SIWS Authentication & Seeker Genesis Token + .skr domain profile
async function handleSiwsNonce(c: Context<{ Bindings: Env }>) {
  if (!(await checkRateLimit(c, 'auth', 10))) {
    return c.json({ error: 'Too many authentication requests. Please wait.' }, 429)
  }
  try {
    const payload = await issueSiwsNonce(c.env)
    return c.json(payload)
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Failed to issue SIWS nonce.' },
      503,
    )
  }
}

async function handleSiwsVerify(c: Context<{ Bindings: Env }>) {
  if (!(await checkRateLimit(c, 'auth', 10))) {
    return c.json({ error: 'Too many authentication requests. Please wait.' }, 429)
  }
  const body = (await c.req.json().catch(() => null)) as {
    address?: string
    nonce?: string
    signature?: number[]
    signedMessage?: number[]
  } | null

  if (!body?.address || !body.nonce || !body.signature || !body.signedMessage) {
    return c.json({ error: 'Missing required SIWS verification fields.' }, 400)
  }

  try {
    const result = await verifySeekerOwnership(c.env, {
      address: body.address,
      nonce: body.nonce,
      signature: body.signature,
      signedMessage: body.signedMessage,
    })
    return c.json(result, result.verified ? 200 : 401)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    const status = msg.includes('Malformed') || msg.includes('nonce') ? 400 : 503
    return c.json({ error: msg }, status)
  }
}

app.post('/seeker/nonce', handleSiwsNonce)
app.post('/auth/nonce', handleSiwsNonce)
app.post('/seeker/verify', handleSiwsVerify)
app.post('/auth/verify', handleSiwsVerify)

app.get('/seeker/profile', async (c) => {
  if (!(await checkRateLimit(c, 'seeker-profile', 30))) {
    return c.json({ error: 'Too many requests. Please slow down.' }, 429)
  }
  const owner = (c.req.query('owner') ?? '').trim()
  if (!isValidSolanaAddress(owner)) {
    return c.json({ error: 'Valid owner public key is required.' }, 400)
  }
  const profile = await fetchSeekerProfile(c.env, owner)
  return c.json(profile)
})

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      runScheduledMonitor(env)
        .then((stats) => {
          console.log(JSON.stringify({ event: 'cron_monitor_done', ...stats }))
        })
        .catch((err) => {
          console.error(JSON.stringify({ event: 'cron_monitor_error', error: String(err) }))
        }),
    )
  },
}
