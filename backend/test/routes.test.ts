import { afterEach, describe, expect, it, vi } from 'vitest'
import { runScheduledMonitor } from '../src/alerts'
import worker from '../src/index'
import type { Env } from '../src/types'

function createMockKv(): KVNamespace {
  const store = new Map<string, string>()
  return {
    async get(key: string, type?: 'text' | 'json') {
      const val = store.get(key)
      if (val === undefined) return null
      return type === 'json' ? JSON.parse(val) : val
    },
    async put(key: string, value: string) {
      store.set(key, value)
    },
    async delete(key: string) {
      store.delete(key)
    },
  } as unknown as KVNamespace
}

function makeEnv(overrides?: Partial<Env>): Env {
  return {
    ALARM_KV: createMockKv(),
    COINGECKO_BASE_URL: 'https://pro-api.coingecko.com/api/v3/onchain',
    COINGECKO_API_HEADER: 'x-cg-pro-api-key',
    GECKOTERMINAL_BASE_URL: 'https://api.geckoterminal.com/api/v2',
    SOLANA_RPC_URL: 'https://api.mainnet-beta.solana.com',
    JUPITER_API_BASE: 'https://lite-api.jup.ag/swap/v1',
    SIWS_DOMAIN: 'exit-alarm.app',
    SIWS_URI: 'https://exit-alarm.app',
    ...overrides,
  }
}

describe('Worker HTTP routes', () => {
  it('GET /health returns ok, attribution, and keyless mode when no API key is set', async () => {
    const res = await worker.fetch(new Request('https://exit-alarm.test/health'), makeEnv())
    expect(res.status).toBe(200)
    const body = (await res.json()) as { status: string; dataSource: string; attribution: string }
    expect(body.status).toBe('ok')
    expect(body.dataSource).toBe('geckoterminal-keyless')
    expect(body.attribution).toBe('Data by CoinGecko API')
  })

  it('rejects malformed addresses with 400 on /portfolio, /token/:mint, and /quote', async () => {
    const env = makeEnv()
    const r1 = await worker.fetch(new Request('https://exit-alarm.test/portfolio?owner=bad'), env)
    expect(r1.status).toBe(400)

    const r2 = await worker.fetch(new Request('https://exit-alarm.test/token/not-a-mint'), env)
    expect(r2.status).toBe(400)

    const r3 = await worker.fetch(
      new Request('https://exit-alarm.test/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputMint: 'bad', amount: '0' }),
      }),
      env,
    )
    expect(r3.status).toBe(400)
  })

  it('persists alert rules via POST /register and returns them via GET /alerts', async () => {
    const env = makeEnv()
    const owner = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'

    const regRes = await worker.fetch(
      new Request('https://exit-alarm.test/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner,
          rules: { enabled: true, maxRiskScore: 55, watchedMints: [owner] },
        }),
      }),
      env,
    )
    expect(regRes.status).toBe(200)

    const alertRes = await worker.fetch(
      new Request(`https://exit-alarm.test/alerts?owner=${owner}`),
      env,
    )
    expect(alertRes.status).toBe(200)
    const data = (await alertRes.json()) as { rules: { maxRiskScore: number }; attribution: string }
    expect(data.rules.maxRiskScore).toBe(55)
    expect(data.attribution).toBe('Data by CoinGecko API')
  })

  it('POST /seeker/nonce issues a solana:mainnet SIWS nonce stored in KV', async () => {
    const env = makeEnv()
    const res = await worker.fetch(
      new Request('https://exit-alarm.test/seeker/nonce', { method: 'POST' }),
      env,
    )
    expect(res.status).toBe(200)
    const payload = (await res.json()) as { nonce: string; chainId: string; domain: string }
    expect(payload.nonce).toHaveLength(32)
    expect(payload.chainId).toBe('solana:mainnet')
    expect(payload.domain).toBe('exit-alarm.app')
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('retries upstream HTTP 429 once and succeeds on retry', async () => {
    const env = makeEnv()
    let calls = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls += 1
      if (calls === 1) {
        return new Response('rate limited', { status: 429, headers: { 'retry-after': '0' } })
      }
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 'solana_DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
              attributes: {
                address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
                name: 'Bonk',
                symbol: 'Bonk',
                decimals: 5,
                price_usd: '0.000002',
                total_reserve_in_usd: '250000',
              },
              relationships: { top_pools: { data: [] } },
            },
          ],
          included: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    const res = await worker.fetch(
      new Request('https://exit-alarm.test/token/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'),
      env,
    )
    expect(res.status).toBe(200)
    expect(calls).toBeGreaterThanOrEqual(2)
    const body = (await res.json()) as { symbol: string; attribution: string }
    expect(body.symbol).toBe('Bonk')
    expect(body.attribution).toBe('Data by CoinGecko API')
  })

  it('falls back to stale KV cache when upstream returns repeated 429', async () => {
    const env = makeEnv()
    const staleKey =
      'stale:cg:geckoterminal-keyless:/networks/solana/tokens/multi/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263?include=top_pools'
    await env.ALARM_KV!.put(
      staleKey,
      JSON.stringify({
        data: [
          {
            id: 'solana_DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
            attributes: {
              address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
              name: 'Bonk',
              symbol: 'Bonk',
              decimals: 5,
              price_usd: '0.0000018',
              total_reserve_in_usd: '200000',
            },
            relationships: { top_pools: { data: [] } },
          },
        ],
        included: [],
      }),
    )

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('rate limited', { status: 429, headers: { 'retry-after': '0' } }),
    )

    const res = await worker.fetch(
      new Request('https://exit-alarm.test/token/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'),
      env,
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as { symbol: string; priceUsd: number }
    expect(body.symbol).toBe('Bonk')
    expect(body.priceUsd).toBeCloseTo(0.0000018, 8)
  })

  it('queues server rug alert via POST /alerts/trigger-test and returns it from GET /alerts for WorkManager', async () => {
    const env = makeEnv()
    const triggerRes = await worker.fetch(
      new Request('https://exit-alarm.test/alerts/trigger-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: 'demo-watchlist',
          symbol: 'HALH',
          riskScore: 98,
          priceUsd: 0.000000488,
        }),
      }),
      env,
    )
    expect(triggerRes.status).toBe(200)
    const triggered = (await triggerRes.json()) as {
      ok: boolean
      queuedForBackgroundWorker: boolean
      alert: { id: string; title: string; body: string }
    }
    expect(triggered.ok).toBe(true)
    expect(triggered.queuedForBackgroundWorker).toBe(true)
    expect(triggered.alert.title).toContain('HALH')
    expect(triggered.alert.body).toContain('Data by CoinGecko API')

    const pollRes = await worker.fetch(
      new Request('https://exit-alarm.test/alerts?owner=demo-watchlist'),
      env,
    )
    expect(pollRes.status).toBe(200)
    const polled = (await pollRes.json()) as { alerts: Array<{ id: string }> }
    expect(polled.alerts[0]?.id).toBe(triggered.alert.id)
  })

  it('performs 0 ALARM_KV.put calls on GET /token/:mint upstream 200 OK', async () => {
    const env = makeEnv()
    const putSpy = vi.spyOn(env.ALARM_KV!, 'put')

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'solana_DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
              attributes: {
                address: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
                name: 'Bonk',
                symbol: 'Bonk',
                decimals: 5,
                price_usd: '0.0000019',
                total_reserve_in_usd: '250000',
              },
              relationships: { top_pools: { data: [] } },
            },
          ],
          included: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const res = await worker.fetch(
      new Request('https://exit-alarm.test/token/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'),
      env,
    )
    expect(res.status).toBe(200)
    expect(putSpy).not.toHaveBeenCalled()
  })

  it('survives KV put 429 quota exhaustion across /seeker/nonce, /register, /alerts/trigger-test, /alerts, and cron monitor', async () => {
    const env = makeEnv()
    const owner = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
    vi.spyOn(env.ALARM_KV!, 'put').mockRejectedValue(
      new Error('KV PUT failed: 429 Too Many Requests'),
    )

    const nonceRes = await worker.fetch(
      new Request('https://exit-alarm.test/seeker/nonce', { method: 'POST' }),
      env,
    )
    expect(nonceRes.status).toBe(200)
    const nonceJson = (await nonceRes.json()) as { nonce: string }
    expect(nonceJson.nonce).toHaveLength(32)

    const regRes = await worker.fetch(
      new Request('https://exit-alarm.test/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner,
          rules: { enabled: true, maxRiskScore: 55, watchedMints: [owner] },
        }),
      }),
      env,
    )
    expect(regRes.status).toBe(200)

    const trigRes = await worker.fetch(
      new Request('https://exit-alarm.test/alerts/trigger-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ owner, symbol: 'BONK', riskScore: 90 }),
      }),
      env,
    )
    expect(trigRes.status).toBe(200)

    const alertsRes = await worker.fetch(
      new Request(`https://exit-alarm.test/alerts?owner=${owner}`),
      env,
    )
    expect(alertsRes.status).toBe(200)
    const alertsJson = (await alertsRes.json()) as { alerts: Array<{ symbol: string }> }
    expect(alertsJson.alerts.length).toBeGreaterThanOrEqual(1)
    expect(alertsJson.alerts[0]?.symbol).toBe('BONK')

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: `solana_${owner}`,
              attributes: {
                address: owner,
                name: 'Bonk',
                symbol: 'Bonk',
                decimals: 5,
                price_usd: '0.0000019',
                total_reserve_in_usd: '250000',
              },
              relationships: { top_pools: { data: [] } },
            },
          ],
          included: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    const cronStats = await runScheduledMonitor(env)
    expect(cronStats.checkedOwners).toBeGreaterThanOrEqual(1)
    expect(cronStats.checkedMints).toBeGreaterThanOrEqual(1)
  })

  it('computes demo-watchlist rawBalance using resolved market decimals (5 for BONK, 9 for 9-dec mint)', async () => {
    const env = makeEnv()
    const bonkMint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
    const nineDecMint = '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr'

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/tokens/multi/')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: `solana_${bonkMint}`,
                attributes: {
                  address: bonkMint,
                  name: 'Bonk',
                  symbol: 'BONK',
                  decimals: 5,
                  price_usd: '0.00000192',
                  total_reserve_in_usd: '500000',
                },
                relationships: { top_pools: { data: [] } },
              },
              {
                id: `solana_${nineDecMint}`,
                attributes: {
                  address: nineDecMint,
                  name: 'Popcat',
                  symbol: 'POPCAT',
                  decimals: 9,
                  price_usd: '0.12',
                  total_reserve_in_usd: '500000',
                },
                relationships: { top_pools: { data: [] } },
              },
            ],
            included: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const res = await worker.fetch(
      new Request(`https://exit-alarm.test/portfolio?mints=${bonkMint},${nineDecMint}`),
      env,
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      tokens: Array<{ mint: string; decimals: number; uiBalance: number; rawBalance: string }>
    }

    const bonk = body.tokens.find((t) => t.mint === bonkMint)
    const popcat = body.tokens.find((t) => t.mint === nineDecMint)
    expect(bonk?.decimals).toBe(5)
    expect(bonk?.rawBalance).toBe('100000000') // 1000 * 10^5
    expect(popcat?.decimals).toBe(9)
    expect(popcat?.rawBalance).toBe('1000000000000') // 1000 * 10^9
  })

  it('serves /.well-known/assetlinks.json with normalized uppercase colon-separated SHA-256', async () => {
    const emptyRes = await worker.fetch(
      new Request('https://exit-alarm.test/.well-known/assetlinks.json'),
      makeEnv({ ANDROID_CERT_SHA256: '' }),
    )
    expect(emptyRes.status).toBe(200)
    expect(await emptyRes.json()).toEqual([])

    const rawHex = 'aa11bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff00112233'
    const res = await worker.fetch(
      new Request('https://exit-alarm.test/.well-known/assetlinks.json'),
      makeEnv({ ANDROID_PACKAGE_NAME: 'com.exitalarm.app', ANDROID_CERT_SHA256: rawHex }),
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as Array<{
      target: { package_name: string; sha256_cert_fingerprints: string[] }
    }>
    expect(body).toHaveLength(1)
    expect(body[0].target.package_name).toBe('com.exitalarm.app')
    expect(body[0].target.sha256_cert_fingerprints[0]).toBe(
      'AA:11:BB:22:CC:33:DD:44:EE:55:FF:66:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33',
    )
  })

  it('serves valid PNG bytes on GET /icon.png and headers on HEAD /icon.png', async () => {
    const env = makeEnv()
    const getRes = await worker.fetch(new Request('https://exit-alarm.test/icon.png'), env)
    expect(getRes.status).toBe(200)
    expect(getRes.headers.get('content-type')).toBe('image/png')
    const bytes = new Uint8Array(await getRes.arrayBuffer())
    expect(bytes.byteLength).toBe(1129)
    expect(Array.from(bytes.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])

    const headRes = await worker.fetch(
      new Request('https://exit-alarm.test/icon.png', { method: 'HEAD' }),
      env,
    )
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get('content-type')).toBe('image/png')
  })

  it('enforces read-only demo-watchlist and Seeker Pro watchedMints limits on POST /register', async () => {
    const env = makeEnv()
    const putSpy = vi.spyOn(env.ALARM_KV!, 'put')

    const demoRes = await worker.fetch(
      new Request('https://exit-alarm.test/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ owner: 'demo-watchlist', rules: { maxRiskScore: 50 } }),
      }),
      env,
    )
    expect(demoRes.status).toBe(200)
    const demoBody = (await demoRes.json()) as { ok: boolean; readOnlyDemo: boolean }
    expect(demoBody.ok).toBe(true)
    expect(demoBody.readOnlyDemo).toBe(true)
    expect(putSpy).not.toHaveBeenCalled()

    const stdOwner = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
    const manyMints = [
      'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
      'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
      'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
      '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
      'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      'So11111111111111111111111111111111111111112',
      'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
    ]

    const stdRes = await worker.fetch(
      new Request('https://exit-alarm.test/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ owner: stdOwner, rules: { watchedMints: manyMints } }),
      }),
      env,
    )
    expect(stdRes.status).toBe(200)
    const stdBody = (await stdRes.json()) as {
      isSeekerPro: boolean
      maxWatchedMints: number
      registration: { rules: { watchedMints: string[] } }
    }
    expect(stdBody.isSeekerPro).toBe(false)
    expect(stdBody.maxWatchedMints).toBe(5)
    expect(stdBody.registration.rules.watchedMints).toHaveLength(5)

    const proOwner = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
    await env.ALARM_KV!.put(
      `seeker:verified:${proOwner}`,
      JSON.stringify({ sgtMints: ['SgtMint11111111111111111111111111111111111'], verifiedAt: new Date().toISOString() }),
    )
    const proRes = await worker.fetch(
      new Request('https://exit-alarm.test/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ owner: proOwner, rules: { watchedMints: manyMints } }),
      }),
      env,
    )
    expect(proRes.status).toBe(200)
    const proBody = (await proRes.json()) as {
      isSeekerPro: boolean
      maxWatchedMints: number
      registration: { rules: { watchedMints: string[] } }
    }
    expect(proBody.isSeekerPro).toBe(true)
    expect(proBody.maxWatchedMints).toBe(30)
    expect(proBody.registration.rules.watchedMints).toHaveLength(7)
  })

  it('deduplicates watched mints across multiple owners in runScheduledMonitor', async () => {
    const env = makeEnv()
    const mintA = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
    const mintB = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
    const owners = [
      'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
      '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
      'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
    ]

    for (const owner of owners) {
      await worker.fetch(
        new Request('https://exit-alarm.test/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ owner, rules: { enabled: true, watchedMints: [mintA, mintB] } }),
        }),
        env,
      )
    }

    let multiCalls = 0
    const infoCallsByMint = new Map<string, number>()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/tokens/multi/')) {
        multiCalls += 1
        return new Response(
          JSON.stringify({
            data: [
              {
                id: `solana_${mintA}`,
                attributes: { address: mintA, name: 'Bonk', symbol: 'BONK', decimals: 5, price_usd: '0.000002', total_reserve_in_usd: '250000' },
                relationships: { top_pools: { data: [] } },
              },
              {
                id: `solana_${mintB}`,
                attributes: { address: mintB, name: 'Wif', symbol: 'WIF', decimals: 6, price_usd: '0.5', total_reserve_in_usd: '400000' },
                relationships: { top_pools: { data: [] } },
              },
            ],
            included: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/info')) {
        const match = /\/tokens\/([^/]+)\/info/.exec(url)
        const m = match?.[1] ?? url
        infoCallsByMint.set(m, (infoCallsByMint.get(m) ?? 0) + 1)
        return new Response(JSON.stringify({ data: { attributes: { mint_authority: 'no', freeze_authority: 'no' } } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 })
    })

    const stats = await runScheduledMonitor(env)
    expect(stats.checkedOwners).toBeGreaterThanOrEqual(3)
    expect(stats.checkedMints).toBeGreaterThanOrEqual(6)
    expect(multiCalls).toBe(1)
    expect(infoCallsByMint.get(mintA)).toBe(1)
    expect(infoCallsByMint.get(mintB)).toBe(1)
    expect(Math.max(...infoCallsByMint.values())).toBe(1)
    expect(multiCalls + infoCallsByMint.size).toBeLessThan(15)
  })

  it('enriches GET /token/:mint with CoinGecko Pro liquidity_events, top_holders, and Token-2022 traps (and handles 400 DEX fallback)', async () => {
    const proEnv = makeEnv({ COINGECKO_API_KEY: 'CG-pro-test-key' })
    const mint = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo'
    const pool = 'G9YxfMcZQiW7EmsU1Asxuomcm5iQrBDKpbozuTM2iwne'
    const devAddr = '8wUyLahcTw85GWGxsXWNgPF7DEbMPH45zpkjJnxPYrNP'

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/tokens/multi/')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: `solana_${mint}`,
                attributes: {
                  address: mint,
                  name: 'TrapToken',
                  symbol: 'TRAP',
                  decimals: 6,
                  price_usd: '0.01',
                  total_reserve_in_usd: '40000',
                },
                relationships: { top_pools: { data: [{ id: `solana_${pool}` }] } },
              },
            ],
            included: [
              {
                id: `solana_${pool}`,
                type: 'pool',
                attributes: { address: pool, name: 'TRAP / SOL', reserve_in_usd: '40000', base_token_price_usd: '0.01' },
                relationships: { dex: { data: { id: 'pumpswap' } } },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/info')) {
        return new Response(
          JSON.stringify({
            data: {
              attributes: {
                address: mint,
                symbol: 'TRAP',
                mint_authority: 'no',
                freeze_authority: 'no',
                developer_address: devAddr,
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/liquidity_events')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                attributes: {
                  tx_hash: 'txRemove123456789',
                  tx_from_address: devAddr,
                  block_timestamp: new Date().toISOString(),
                  kind: 'remove',
                  volume_in_usd: '12500.50',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/top_holders')) {
        return new Response(
          JSON.stringify({
            data: {
              attributes: {
                holders: [{ rank: 1, address: devAddr, percentage: '34.5' }],
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('solana')) {
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              value: {
                owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
                data: {
                  program: 'spl-token-2022',
                  parsed: {
                    info: {
                      mintAuthority: null,
                      freezeAuthority: null,
                      extensions: [
                        { extension: 'permanentDelegate', state: { delegate: devAddr } },
                        { extension: 'transferFeeConfig', state: { newerTransferFee: { transferFeeBasisPoints: 500 } } },
                      ],
                    },
                  },
                },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 })
    })

    const res = await worker.fetch(new Request(`https://exit-alarm.test/token/${mint}`), proEnv)
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      liquidityEvents: { supported: boolean; removals24hCount: number; removed24hUsd: number; deployerPulledLiquidity: boolean }
      token2022: { program: string; permanentDelegate: string | null; transferFeeBps: number | null }
      topSingleWhalePct: number | null
    }
    expect(body.liquidityEvents.supported).toBe(true)
    expect(body.liquidityEvents.removals24hCount).toBe(1)
    expect(body.liquidityEvents.removed24hUsd).toBeCloseTo(12500.5, 1)
    expect(body.liquidityEvents.deployerPulledLiquidity).toBe(true)
    expect(body.token2022.program).toBe('token-2022')
    expect(body.token2022.permanentDelegate).toBe(devAddr)
    expect(body.token2022.transferFeeBps).toBe(500)
    expect(body.topSingleWhalePct).toBeCloseTo(34.5, 1)

    // Now test HTTP 400 from /liquidity_events on unsupported DEX (must not fail /token/:mint)
    const proEnv2 = makeEnv({ COINGECKO_API_KEY: 'CG-pro-test-key' })
    const mint2 = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
    const pool2 = 'RaydiumPool11111111111111111111111111111111'
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/tokens/multi/')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: `solana_${mint2}`,
                attributes: { address: mint2, name: 'Jup', symbol: 'JUP', decimals: 6, price_usd: '1.0', total_reserve_in_usd: '500000' },
                relationships: { top_pools: { data: [{ id: `solana_${pool2}` }] } },
              },
            ],
            included: [
              {
                id: `solana_${pool2}`,
                type: 'pool',
                attributes: { address: pool2, name: 'JUP / USDC', reserve_in_usd: '500000', base_token_price_usd: '1.0' },
                relationships: { dex: { data: { id: 'raydium-clmm' } } },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/liquidity_events')) {
        return new Response(JSON.stringify({ error: 'unsupported dex' }), { status: 400 })
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 })
    })

    const res2 = await worker.fetch(new Request(`https://exit-alarm.test/token/${mint2}`), proEnv2)
    expect(res2.status).toBe(200)
    const body2 = (await res2.json()) as { liquidityEvents: { supported: boolean; coverageNote: string } }
    expect(body2.liquidityEvents.supported).toBe(false)
    expect(body2.liquidityEvents.coverageNote).toContain('raydium-clmm')
  })
})
