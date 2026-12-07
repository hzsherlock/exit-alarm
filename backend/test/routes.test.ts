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
})
