import { describe, expect, it } from 'vitest'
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
})
