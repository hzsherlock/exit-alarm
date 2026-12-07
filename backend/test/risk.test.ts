import { describe, expect, it } from 'vitest'
import { computeRiskAssessment, evaluateAlertTriggers } from '../src/risk'
import { DEFAULT_ALERT_RULES } from '../src/alerts'
import { resolveDataSource } from '../src/coingecko'
import type { Env } from '../src/types'

describe('computeRiskAssessment', () => {
  it('scores a clean established token as LOW risk', () => {
    const res = computeRiskAssessment({
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      top10HolderPct: 35,
      liquidityUsd: 1_200_000,
      poolAgeHours: 1400,
      sellBuyRatio1h: 1.1,
      priceChange1hPct: 2.4,
      gtScore: 82,
      isHoneypot: 'no',
      developerHoldingPct: 0,
    })

    expect(res.score).toBe(0)
    expect(res.level).toBe('LOW')
    expect(res.factors.some((f) => f.id === 'mint_authority_ok')).toBe(true)
  })

  it('flags rug pull signals and clamps score at 100', () => {
    const res = computeRiskAssessment({
      mintAuthorityActive: true, // +20
      freezeAuthorityActive: true, // +15
      top10HolderPct: 86, // +25
      liquidityUsd: 2400, // +15
      poolAgeHours: 1.5, // +10
      sellBuyRatio1h: 4.5, // +10
      priceChange1hPct: -62, // +15
      gtScore: 18,
      isHoneypot: 'yes', // +25
      developerHoldingPct: 30,
    })

    expect(res.score).toBe(100)
    expect(res.level).toBe('CRITICAL')
    expect(res.factors.map((f) => f.id)).toEqual(
      expect.arrayContaining([
        'mint_authority',
        'freeze_authority',
        'top10_extreme',
        'micro_liquidity',
        'fresh_pool',
        'sell_pressure',
        'price_crash_1h',
        'honeypot',
      ]),
    )
  })

  it('applies 50-80% top-10 holder tier (+15) properly', () => {
    const res = computeRiskAssessment({
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      top10HolderPct: 62,
      liquidityUsd: 50_000,
      poolAgeHours: 72,
      sellBuyRatio1h: 1.0,
      priceChange1hPct: -5,
      gtScore: 60,
      isHoneypot: 'unknown',
      developerHoldingPct: 2,
    })

    expect(res.score).toBe(15)
    expect(res.level).toBe('LOW')
    expect(res.factors.some((f) => f.id === 'top10_high')).toBe(true)
  })

  it('describes 0-buy sell flow accurately without misleading x sells/buys ratio', () => {
    const elevated = computeRiskAssessment({
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      top10HolderPct: 30,
      liquidityUsd: 500_000,
      poolAgeHours: 500,
      sellBuyRatio1h: null,
      buys1h: 0,
      sells1h: 2,
      priceChange1hPct: 0,
      gtScore: 70,
      isHoneypot: 'no',
      developerHoldingPct: 0,
    })

    expect(elevated.score).toBe(8)
    const elevatedFactor = elevated.factors.find((f) => f.id === 'elevated_sells')
    expect(elevatedFactor?.label).toContain('100% sell flow')
    expect(elevatedFactor?.label).toContain('0 buys in 1h')
    expect(elevatedFactor?.label).not.toContain('sells/buys')

    const heavy = computeRiskAssessment({
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      top10HolderPct: 30,
      liquidityUsd: 500_000,
      poolAgeHours: 500,
      sellBuyRatio1h: null,
      buys1h: 0,
      sells1h: 5,
      priceChange1hPct: 0,
      gtScore: 70,
      isHoneypot: 'no',
      developerHoldingPct: 0,
    })

    expect(heavy.score).toBe(15)
    const heavyFactor = heavy.factors.find((f) => f.id === 'sell_pressure')
    expect(heavyFactor?.label).toContain('100% sell flow')
    expect(heavyFactor?.label).toContain('0 buys in 1h')
    expect(heavyFactor?.label).not.toContain('sells/buys')
  })
})

describe('evaluateAlertTriggers', () => {
  it('triggers critical rug alarm on >40% liquidity pull', () => {
    const event = evaluateAlertTriggers({
      owner: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
      previous: {
        mint: 'Mint111111111111111111111111111111111111111',
        symbol: 'RUGX',
        priceUsd: 0.01,
        liquidityUsd: 100_000,
        top10HolderPct: 55,
        riskScore: 30,
        capturedAt: '2026-12-06T00:00:00Z',
      },
      current: {
        mint: 'Mint111111111111111111111111111111111111111',
        symbol: 'RUGX',
        priceUsd: 0.004,
        liquidityUsd: 40_000,
        top10HolderPct: 45,
        riskScore: 75,
        capturedAt: '2026-12-06T00:01:00Z',
      },
      priceChange1hPct: -42,
      rules: DEFAULT_ALERT_RULES,
    })

    expect(event).not.toBeNull()
    expect(event?.severity).toBe('critical')
    expect(event?.body).toContain('Data by CoinGecko API')
    expect(event?.reason).toContain('Liquidity dropped 60.0%')
  })

  it('formats micro-cap price floor alerts without scientific e-notation', () => {
    const mint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
    const event = evaluateAlertTriggers({
      owner: mint,
      previous: null,
      current: {
        mint,
        symbol: 'BONK',
        priceUsd: 0.00000189,
        liquidityUsd: 150_000,
        top10HolderPct: 40,
        riskScore: 15,
        capturedAt: '2026-12-07T00:00:00Z',
      },
      priceChange1hPct: -5,
      rules: {
        ...DEFAULT_ALERT_RULES,
        priceThresholds: {
          [mint]: 0.0000021,
        },
      },
    })

    expect(event).not.toBeNull()
    expect(event?.reason).toContain('$0.00000189')
    expect(event?.reason).toContain('$0.0000021')
    expect(event?.reason).not.toMatch(/\de-\d/i)
  })
})

describe('resolveDataSource', () => {
  const baseEnv: Env = {
    COINGECKO_BASE_URL: 'https://pro-api.coingecko.com/api/v3/onchain',
    COINGECKO_API_HEADER: 'x-cg-pro-api-key',
    GECKOTERMINAL_BASE_URL: 'https://api.geckoterminal.com/api/v2',
    SOLANA_RPC_URL: 'https://api.mainnet-beta.solana.com',
    JUPITER_API_BASE: 'https://lite-api.jup.ag/swap/v1',
    SIWS_DOMAIN: 'exit-alarm.app',
    SIWS_URI: 'https://exit-alarm.app',
  }

  it('uses keyless GeckoTerminal fallback when COINGECKO_API_KEY is empty', () => {
    const resolved = resolveDataSource({ ...baseEnv, COINGECKO_API_KEY: '   ' })
    expect(resolved.mode).toBe('geckoterminal-keyless')
    expect(resolved.baseUrl).toBe('https://api.geckoterminal.com/api/v2')
    expect(resolved.headers['x-cg-pro-api-key']).toBeUndefined()
  })

  it('switches to CoinGecko Pro when COINGECKO_API_KEY is provided', () => {
    const resolved = resolveDataSource({ ...baseEnv, COINGECKO_API_KEY: 'CG-test-key' })
    expect(resolved.mode).toBe('coingecko-pro')
    expect(resolved.baseUrl).toBe('https://pro-api.coingecko.com/api/v3/onchain')
    expect(resolved.headers['x-cg-pro-api-key']).toBe('CG-test-key')
  })
})
