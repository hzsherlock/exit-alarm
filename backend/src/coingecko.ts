import type { Env, LiquidityRemovalSummary, OhlcvCandle, PoolSummary, RecentTrade } from './types'

export interface OnchainTokenData {
  mint: string
  name: string
  symbol: string
  decimals: number
  imageUrl: string | null
  priceUsd: number
  fdvUsd: number | null
  marketCapUsd: number | null
  totalReserveUsd: number
  volume24hUsd: number
  topPools: PoolSummary[]
}

export interface OnchainTokenInfo {
  mint: string
  name: string
  symbol: string
  imageUrl: string | null
  mintAuthority: string
  freezeAuthority: string
  isHoneypot: string
  gtScore: number | null
  gtVerified: boolean
  holdersCount: number | null
  top10Pct: number | null
  next10Pct: number | null
  next20Pct: number | null
  restPct: number | null
  developerAddress: string | null
  developerHoldingPct: number | null
}

export function resolveDataSource(env: Env): {
  mode: 'coingecko-pro' | 'geckoterminal-keyless'
  baseUrl: string
  headers: Record<string, string>
} {
  const apiKey = env.COINGECKO_API_KEY?.trim()
  if (apiKey && apiKey.length > 0) {
    return {
      mode: 'coingecko-pro',
      baseUrl: (env.COINGECKO_BASE_URL || 'https://pro-api.coingecko.com/api/v3/onchain').replace(/\/+$/, ''),
      headers: {
        Accept: 'application/json',
        [env.COINGECKO_API_HEADER || 'x-cg-pro-api-key']: apiKey,
      },
    }
  }
  return {
    mode: 'geckoterminal-keyless',
    baseUrl: (env.GECKOTERMINAL_BASE_URL || 'https://api.geckoterminal.com/api/v2').replace(/\/+$/, ''),
    headers: {
      Accept: 'application/json',
    },
  }
}

function toNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function computePoolAgeHours(createdAt: string | null | undefined): number | null {
  if (!createdAt) return null
  const ms = Date.parse(createdAt)
  if (!Number.isFinite(ms)) return null
  return Math.max(0, (Date.now() - ms) / 3_600_000)
}

interface RawPoolResource {
  id?: string
  type?: string
  attributes?: {
    address?: string
    name?: string
    pool_created_at?: string | null
    base_token_price_usd?: string | null
    token_price_usd?: string | null
    reserve_in_usd?: string | null
    price_change_percentage?: {
      m5?: string | null
      h1?: string | null
      h24?: string | null
    }
    transactions?: {
      h1?: { buys?: number; sells?: number }
    }
    volume_usd?: {
      h24?: string | null
    }
  }
  relationships?: {
    dex?: { data?: { id?: string } }
    base_token?: { data?: { id?: string } }
  }
}

function parsePoolResource(raw: RawPoolResource): PoolSummary {
  const attr = raw.attributes ?? {}
  const createdAt = attr.pool_created_at ?? null
  return {
    address: attr.address ?? raw.id?.replace(/^solana_/, '') ?? '',
    name: attr.name ?? 'Unknown Pool',
    dex: raw.relationships?.dex?.data?.id ?? 'solana-dex',
    reserveUsd: toNum(attr.reserve_in_usd) ?? 0,
    priceUsd: toNum(attr.base_token_price_usd ?? attr.token_price_usd) ?? 0,
    priceChange5mPct: toNum(attr.price_change_percentage?.m5),
    priceChange1hPct: toNum(attr.price_change_percentage?.h1),
    priceChange24hPct: toNum(attr.price_change_percentage?.h24),
    volume24hUsd: toNum(attr.volume_usd?.h24) ?? 0,
    buys1h: attr.transactions?.h1?.buys ?? 0,
    sells1h: attr.transactions?.h1?.sells ?? 0,
    poolCreatedAt: createdAt,
    poolAgeHours: computePoolAgeHours(createdAt),
  }
}

interface MemCacheEntry {
  data: unknown
  freshUntil: number
  staleUntil: number
}

const ENV_MEMORY_CACHE = new WeakMap<object, Map<string, MemCacheEntry>>()
const MAX_MEM_CACHE_ENTRIES = 250

function getEnvMemCache(env: Env): Map<string, MemCacheEntry> {
  const scopeKey = (env.ALARM_KV as unknown as object | undefined) ?? (env as unknown as object)
  let map = ENV_MEMORY_CACHE.get(scopeKey)
  if (!map) {
    map = new Map<string, MemCacheEntry>()
    ENV_MEMORY_CACHE.set(scopeKey, map)
  }
  return map
}

function setEnvMemCache(env: Env, cacheKey: string, data: unknown, cacheTtlSec: number): void {
  const map = getEnvMemCache(env)
  if (map.has(cacheKey)) {
    map.delete(cacheKey)
  } else if (map.size >= MAX_MEM_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value
    if (oldestKey !== undefined) map.delete(oldestKey)
  }
  const now = Date.now()
  map.set(cacheKey, {
    data,
    freshUntil: now + Math.max(60, cacheTtlSec) * 1000,
    staleUntil: now + 3_600_000,
  })
}

function getDefaultEdgeCache(): Cache | null {
  try {
    return (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default ?? null
  } catch {
    return null
  }
}

function edgeCacheRequest(kind: 'fresh' | 'stale', cacheKey: string): Request {
  return new Request(`https://cache.exit-alarm.internal/${kind}/${encodeURIComponent(cacheKey)}`, {
    method: 'GET',
  })
}

async function readEdgeCache<T>(kind: 'fresh' | 'stale', cacheKey: string): Promise<T | null> {
  const edgeCache = getDefaultEdgeCache()
  if (!edgeCache) return null
  try {
    const matched = await edgeCache.match(edgeCacheRequest(kind, cacheKey))
    if (!matched) return null
    return (await matched.json()) as T
  } catch {
    return null
  }
}

async function writeEdgeCache(
  kind: 'fresh' | 'stale',
  cacheKey: string,
  data: unknown,
  ttlSec: number,
): Promise<void> {
  const edgeCache = getDefaultEdgeCache()
  if (!edgeCache) return
  try {
    await edgeCache.put(
      edgeCacheRequest(kind, cacheKey),
      new Response(JSON.stringify(data), {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': `public, max-age=${Math.max(60, ttlSec)}`,
        },
      }),
    )
  } catch {
    // Non-fatal Edge Cache write error
  }
}

async function fetchJsonWithCache<T>(
  env: Env,
  path: string,
  cacheTtlSec: number,
  options?: { nullOnStatuses?: number[] },
): Promise<T | null> {
  const source = resolveDataSource(env)
  const cacheKey = `cg:${source.mode}:${path}`
  const staleKey = `stale:${cacheKey}`

  if (cacheTtlSec > 0) {
    const memEntry = getEnvMemCache(env).get(cacheKey)
    if (memEntry && Date.now() < memEntry.freshUntil) {
      return memEntry.data as T
    }

    const edgeHit = await readEdgeCache<T>('fresh', cacheKey)
    if (edgeHit !== null) {
      setEnvMemCache(env, cacheKey, edgeHit, cacheTtlSec)
      return edgeHit
    }
  }

  const url = `${source.baseUrl}${path}`
  let lastStatus = 0
  let lastError: unknown = null

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          ...source.headers,
          'User-Agent': 'ExitAlarm-Worker/1.0',
        },
        signal: AbortSignal.timeout(8000),
      })

      lastStatus = res.status
      if (res.ok) {
        const json = (await res.json()) as T
        if (cacheTtlSec > 0) {
          setEnvMemCache(env, cacheKey, json, cacheTtlSec)
          await Promise.all([
            writeEdgeCache('fresh', cacheKey, json, cacheTtlSec),
            writeEdgeCache('stale', cacheKey, json, 3600),
          ])
        }
        return json
      }

      if (res.status === 404) return null
      if (options?.nullOnStatuses?.includes(res.status)) return null

      if ((res.status === 429 || res.status === 503 || res.status === 504) && attempt === 0) {
        const retryAfterSec = Number(res.headers.get('retry-after') ?? 1)
        const delayMs = Math.min(1200, Math.max(250, (Number.isFinite(retryAfterSec) ? retryAfterSec : 1) * 1000))
        await new Promise((r) => setTimeout(r, delayMs))
        continue
      }

      lastError = new Error(`CoinGecko/GeckoTerminal HTTP ${res.status} for ${path}`)
      break
    } catch (err) {
      lastError = err
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 300))
        continue
      }
    }
  }

  // Fallback to stale memory, Edge Cache, or read-only KV cache if upstream rate-limited (429) or timed out
  if (cacheTtlSec > 0) {
    const memStale = getEnvMemCache(env).get(cacheKey)
    if (memStale && Date.now() < memStale.staleUntil) {
      return memStale.data as T
    }

    const edgeStale = await readEdgeCache<T>('stale', cacheKey)
    if (edgeStale !== null) return edgeStale

    if (env.ALARM_KV) {
      try {
        const stale = await env.ALARM_KV.get(staleKey, 'json')
        if (stale !== null) return stale as T
      } catch {
        // Ignore stale KV read failure
      }
    }
  }

  if (lastStatus === 429) {
    throw new Error(`Upstream rate limited (HTTP 429) for ${path}. Please retry shortly.`)
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError ?? `Upstream request failed for ${path}`))
}

export async function fetchTokensMultiWithPools(
  env: Env,
  mints: string[],
): Promise<Map<string, OnchainTokenData>> {
  const unique = Array.from(new Set(mints.filter(Boolean)))
  const result = new Map<string, OnchainTokenData>()
  if (unique.length === 0) return result

  // Batch up to 30 addresses per CoinGecko/GeckoTerminal request
  for (let i = 0; i < unique.length; i += 30) {
    const chunk = unique.slice(i, i + 30)
    const path = `/networks/solana/tokens/multi/${chunk.join(',')}?include=top_pools`

    const payload = await fetchJsonWithCache<{
      data?: Array<{
        id?: string
        attributes?: {
          address?: string
          name?: string
          symbol?: string
          decimals?: number
          image_url?: string | null
          price_usd?: string | null
          fdv_usd?: string | null
          market_cap_usd?: string | null
          total_reserve_in_usd?: string | null
          volume_usd?: { h24?: string | null }
        }
        relationships?: {
          top_pools?: { data?: Array<{ id?: string }> }
        }
      }>
      included?: RawPoolResource[]
    }>(env, path, 60)

    if (!payload?.data) continue

    const poolMap = new Map<string, PoolSummary>()
    for (const inc of payload.included ?? []) {
      if (inc.id) {
        poolMap.set(inc.id, parsePoolResource(inc))
      }
    }

    for (const item of payload.data) {
      const attr = item.attributes ?? {}
      const mint = attr.address ?? item.id?.replace(/^solana_/, '')
      if (!mint) continue

      const topPools = (item.relationships?.top_pools?.data ?? [])
        .map((ref) => (ref.id ? poolMap.get(ref.id) : undefined))
        .filter((p): p is PoolSummary => Boolean(p))
        .sort((a, b) => b.reserveUsd - a.reserveUsd)

      result.set(mint, {
        mint,
        name: attr.name ?? 'Unknown Token',
        symbol: attr.symbol ?? mint.slice(0, 6),
        decimals: attr.decimals ?? 6,
        imageUrl: attr.image_url ?? null,
        priceUsd: toNum(attr.price_usd) ?? topPools[0]?.priceUsd ?? 0,
        fdvUsd: toNum(attr.fdv_usd),
        marketCapUsd: toNum(attr.market_cap_usd),
        totalReserveUsd: toNum(attr.total_reserve_in_usd) ?? topPools[0]?.reserveUsd ?? 0,
        volume24hUsd: toNum(attr.volume_usd?.h24) ?? topPools[0]?.volume24hUsd ?? 0,
        topPools,
      })
    }
  }

  return result
}

export async function fetchTokenInfo(
  env: Env,
  mint: string,
): Promise<OnchainTokenInfo | null> {
  const payload = await fetchJsonWithCache<{
    data?: {
      attributes?: {
        address?: string
        name?: string
        symbol?: string
        image_url?: string | null
        mint_authority?: string | null
        freeze_authority?: string | null
        is_honeypot?: string | null
        gt_score?: number | null
        gt_verified?: boolean | null
        developer_address?: string | null
        developer_holding_percentage?: string | null
        holders?: {
          count?: number | null
          distribution_percentage?: {
            top_10?: string | null
            '11_20'?: string | null
            '21_40'?: string | null
            rest?: string | null
          }
        }
      }
    }
  }>(env, `/networks/solana/tokens/${mint}/info`, 300)

  const attr = payload?.data?.attributes
  if (!attr) return null

  return {
    mint: attr.address ?? mint,
    name: attr.name ?? 'Unknown Token',
    symbol: attr.symbol ?? mint.slice(0, 6),
    imageUrl: attr.image_url ?? null,
    mintAuthority: attr.mint_authority ?? 'unknown',
    freezeAuthority: attr.freeze_authority ?? 'unknown',
    isHoneypot: attr.is_honeypot ?? 'unknown',
    gtScore: toNum(attr.gt_score),
    gtVerified: Boolean(attr.gt_verified),
    holdersCount: attr.holders?.count ?? null,
    top10Pct: toNum(attr.holders?.distribution_percentage?.top_10),
    next10Pct: toNum(attr.holders?.distribution_percentage?.['11_20']),
    next20Pct: toNum(attr.holders?.distribution_percentage?.['21_40']),
    restPct: toNum(attr.holders?.distribution_percentage?.rest),
    developerAddress: attr.developer_address ?? null,
    developerHoldingPct: toNum(attr.developer_holding_percentage),
  }
}

export async function fetchPoolOhlcv(
  env: Env,
  poolAddress: string,
  timeframe: 'minute' | 'hour' | 'day' = 'hour',
  limit = 24,
): Promise<OhlcvCandle[]> {
  if (!poolAddress) return []
  const payload = await fetchJsonWithCache<{
    data?: {
      attributes?: {
        ohlcv_list?: number[][]
      }
    }
  }>(env, `/networks/solana/pools/${poolAddress}/ohlcv/${timeframe}?limit=${limit}`, 120)

  const rows = payload?.data?.attributes?.ohlcv_list ?? []
  return rows
    .filter((row) => Array.isArray(row) && row.length >= 6)
    .map((row) => ({
      timestamp: row[0],
      open: row[1],
      high: row[2],
      low: row[3],
      close: row[4],
      volume: row[5],
    }))
    .reverse()
}

export async function fetchPoolTrades(
  env: Env,
  poolAddress: string,
  limit = 15,
): Promise<RecentTrade[]> {
  if (!poolAddress) return []
  const payload = await fetchJsonWithCache<{
    data?: Array<{
      attributes?: {
        tx_hash?: string
        kind?: string
        volume_in_usd?: string | null
        price_from_in_usd?: string | null
        price_to_in_usd?: string | null
        block_timestamp?: string
      }
    }>
  }>(env, `/networks/solana/pools/${poolAddress}/trades`, 60)

  return (payload?.data ?? []).slice(0, limit).map((item) => {
    const attr = item.attributes ?? {}
    const kind = attr.kind === 'sell' ? 'sell' : 'buy'
    return {
      txHash: attr.tx_hash ?? '',
      kind,
      volumeUsd: toNum(attr.volume_in_usd) ?? 0,
      priceUsd: toNum(kind === 'sell' ? attr.price_from_in_usd : attr.price_to_in_usd) ?? 0,
      timestamp: attr.block_timestamp ?? new Date().toISOString(),
    }
  })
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
}

function mapRawPoolsToRadar(
  pools: RawPoolResource[],
  category: 'new-pool' | 'trending',
  limit: number,
): RadarPoolItem[] {
  const out: RadarPoolItem[] = []
  const seen = new Set<string>()
  for (const raw of pools) {
    const baseId = raw.relationships?.base_token?.data?.id
    if (!baseId || !baseId.startsWith('solana_')) continue
    const mint = baseId.replace(/^solana_/, '')
    if (mint === 'So11111111111111111111111111111111111111112' || seen.has(mint)) continue
    seen.add(mint)
    const parsed = parsePoolResource(raw)
    const symbol = (parsed.name || 'TOKEN').split('/')[0].trim()
    out.push({
      mint,
      poolAddress: parsed.address,
      symbol,
      pairName: parsed.name,
      dex: parsed.dex,
      priceUsd: parsed.priceUsd,
      liquidityUsd: parsed.reserveUsd,
      volume24hUsd: parsed.volume24hUsd,
      priceChange5mPct: parsed.priceChange5mPct,
      priceChange1hPct: parsed.priceChange1hPct,
      priceChange24hPct: parsed.priceChange24hPct,
      buys1h: parsed.buys1h,
      sells1h: parsed.sells1h,
      poolAgeHours: parsed.poolAgeHours,
      category,
    })
    if (out.length >= limit) break
  }
  return out
}

export async function fetchSolanaRadarPools(env: Env): Promise<{
  newPools: RadarPoolItem[]
  trendingPools: RadarPoolItem[]
}> {
  const [newRaw, trendRaw] = await Promise.all([
    fetchJsonWithCache<{ data?: RawPoolResource[] }>(env, '/networks/solana/new_pools?page=1', 60).catch(
      () => null,
    ),
    fetchJsonWithCache<{ data?: RawPoolResource[] }>(
      env,
      '/networks/solana/trending_pools?page=1',
      60,
    ).catch(() => null),
  ])

  return {
    newPools: mapRawPoolsToRadar(newRaw?.data ?? [], 'new-pool', 8),
    trendingPools: mapRawPoolsToRadar(trendRaw?.data ?? [], 'trending', 8),
  }
}

export async function fetchFreshHighRiskMints(
  env: Env,
  count = 2,
): Promise<{ mint: string; symbol: string; demoBalance: number }[]> {
  try {
    const payload = await fetchJsonWithCache<{
      data?: RawPoolResource[]
    }>(env, '/networks/solana/new_pools?page=1', 60)

    const pools = payload?.data ?? []
    const candidates: {
      mint: string
      symbol: string
      demoBalance: number
      dangerRank: number
    }[] = []
    const seen = new Set<string>()

    for (const pool of pools) {
      const baseId = pool.relationships?.base_token?.data?.id
      if (!baseId || !baseId.startsWith('solana_')) continue
      const mint = baseId.replace(/^solana_/, '')
      if (mint === 'So11111111111111111111111111111111111111112' || seen.has(mint)) continue
      const parsed = parsePoolResource(pool)
      if (parsed.priceUsd <= 0) continue
      seen.add(mint)

      let rank = 0
      if (parsed.reserveUsd < 5_000) rank += 35
      else if (parsed.reserveUsd < 25_000) rank += 20
      if ((parsed.poolAgeHours ?? 99) < 1) rank += 25
      else if ((parsed.poolAgeHours ?? 99) < 24) rank += 12
      if ((parsed.priceChange1hPct ?? 0) < -30) rank += 30
      else if ((parsed.priceChange1hPct ?? 0) < -15) rank += 15
      const ratio = parsed.buys1h > 0 ? parsed.sells1h / parsed.buys1h : parsed.sells1h
      if (ratio > 2) rank += 20
      else if (ratio > 1.4) rank += 10

      const symbol = (parsed.name || 'FRESH').split('/')[0].trim()
      const demoBalance = Math.max(100, Math.round(45 / parsed.priceUsd))
      candidates.push({ mint, symbol, demoBalance, dangerRank: rank })
    }

    candidates.sort((a, b) => b.dangerRank - a.dangerRank)
    return candidates.slice(0, count).map(({ mint, symbol, demoBalance }) => ({
      mint,
      symbol,
      demoBalance,
    }))
  } catch {
    return []
  }
}

export async function fetchPoolLiquidityEvents(
  env: Env,
  poolAddress: string,
  options?: { dex?: string | null; developerAddress?: string | null },
): Promise<LiquidityRemovalSummary> {
  const source = resolveDataSource(env)
  if (!poolAddress) {
    return {
      supported: false,
      coverageNote: 'No active DEX pool available for LP event inspection',
      removals24hCount: 0,
      removed24hUsd: 0,
      deployerPulledLiquidity: false,
      latestRemovalTx: null,
      latestRemovalAt: null,
      latestRemovalSender: null,
    }
  }
  if (source.mode !== 'coingecko-pro') {
    return {
      supported: false,
      coverageNote: 'LP event history requires CoinGecko Pro API (keyless fallback active)',
      removals24hCount: 0,
      removed24hUsd: 0,
      deployerPulledLiquidity: false,
      latestRemovalTx: null,
      latestRemovalAt: null,
      latestRemovalSender: null,
    }
  }

  const payload = await fetchJsonWithCache<{
    data?: Array<{
      attributes?: {
        tx_hash?: string | null
        tx_from_address?: string | null
        block_timestamp?: string | null
        kind?: string | null
        volume_in_usd?: string | null
      }
    }>
  }>(
    env,
    `/networks/solana/pools/${poolAddress}/liquidity_events?kind=remove&per_page=20`,
    60,
    { nullOnStatuses: [400, 401, 403, 404, 422] },
  ).catch(() => null)

  if (!payload || !Array.isArray(payload.data)) {
    const dexSuffix = options?.dex ? ` (${options.dex})` : ''
    return {
      supported: false,
      coverageNote: `LP event history not indexed for this DEX${dexSuffix} — CoinGecko indexes PumpSwap & Meteora DAMM v2`,
      removals24hCount: 0,
      removed24hUsd: 0,
      deployerPulledLiquidity: false,
      latestRemovalTx: null,
      latestRemovalAt: null,
      latestRemovalSender: null,
    }
  }

  const cutoffMs = Date.now() - 86_400_000
  const removals24h = payload.data.filter((item) => {
    const attr = item.attributes
    if (!attr || (attr.kind && attr.kind !== 'remove')) return false
    if (!attr.block_timestamp) return true
    const ts = Date.parse(attr.block_timestamp)
    return !Number.isFinite(ts) || ts >= cutoffMs
  })

  const removed24hUsd = removals24h.reduce(
    (sum, item) => sum + (toNum(item.attributes?.volume_in_usd) ?? 0),
    0,
  )
  const devAddr = options?.developerAddress?.trim() || null
  const deployerPulledLiquidity = Boolean(
    devAddr && removals24h.some((item) => item.attributes?.tx_from_address === devAddr),
  )
  const latest = removals24h[0]?.attributes ?? null

  return {
    supported: true,
    coverageNote:
      removals24h.length > 0
        ? 'Indexed CoinGecko Pro LP withdrawal events (last 24h)'
        : 'Indexed DEX pool — 0 LP withdrawals recorded in the last 24h',
    removals24hCount: removals24h.length,
    removed24hUsd,
    deployerPulledLiquidity,
    latestRemovalTx: latest?.tx_hash ?? null,
    latestRemovalAt: latest?.block_timestamp ?? null,
    latestRemovalSender: latest?.tx_from_address ?? null,
  }
}

export async function fetchTokenTopHolders(
  env: Env,
  mint: string,
): Promise<{ topSingleWhalePct: number | null; topHolderAddress: string | null } | null> {
  const source = resolveDataSource(env)
  if (source.mode !== 'coingecko-pro' || !mint) return null

  const payload = await fetchJsonWithCache<{
    data?: {
      attributes?: {
        holders?: Array<{
          rank?: number
          address?: string | null
          percentage?: string | number | null
        }>
      }
    }
  }>(env, `/networks/solana/tokens/${mint}/top_holders`, 300, {
    nullOnStatuses: [400, 401, 403, 404, 422],
  }).catch(() => null)

  const top = payload?.data?.attributes?.holders?.[0]
  if (!top) return null
  return {
    topSingleWhalePct: toNum(top.percentage),
    topHolderAddress: top.address ?? null,
  }
}
