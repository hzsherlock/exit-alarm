import { describe, expect, it } from 'vitest'
import {
  buildTokenRiskMetrics,
  computeExitReality,
  computeRiskAssessment,
  evaluateAlertTriggers,
  evaluateAlertTriggersWithCooldown,
  uiAmountToRawAmountString,
} from '../src/risk'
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

  it('suppresses duplicate alerts within 60-min cooldown unless risk escalates by +15, and triggers floor only on downward crossing', () => {
    const mint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
    const rules = { ...DEFAULT_ALERT_RULES, priceThresholds: { [mint]: 1.0 } }

    const firstSnap = {
      mint,
      symbol: 'TEST',
      priceUsd: 0.9,
      liquidityUsd: 50_000,
      top10HolderPct: 40,
      riskScore: 50,
      capturedAt: '2026-12-13T10:00:00Z',
    }
    const first = evaluateAlertTriggersWithCooldown({
      owner: mint,
      previous: { ...firstSnap, priceUsd: 1.1, capturedAt: '2026-12-13T09:55:00Z' },
      current: firstSnap,
      priceChange1hPct: -30,
      rules,
    })
    expect(first.event).not.toBeNull()

    // 5 minutes later, still below floor and still -30% 1h, same risk score -> suppressed
    const second = evaluateAlertTriggersWithCooldown({
      owner: mint,
      previous: { ...firstSnap, lastAlertAtByKind: first.nextLastAlertAtByKind },
      current: { ...firstSnap, capturedAt: '2026-12-13T10:05:00Z' },
      priceChange1hPct: -30,
      rules,
    })
    expect(second.event).toBeNull()

    // Risk escalates by +20 within cooldown -> bypasses cooldown
    const escalated = evaluateAlertTriggersWithCooldown({
      owner: mint,
      previous: { ...firstSnap, lastAlertAtByKind: first.nextLastAlertAtByKind },
      current: { ...firstSnap, riskScore: 72, capturedAt: '2026-12-13T10:10:00Z' },
      priceChange1hPct: -30,
      rules,
    })
    expect(escalated.event).not.toBeNull()
  })

  it('produces identical risk score via shared buildTokenRiskMetrics for Token-2022 traps', () => {
    const metrics = buildTokenRiskMetrics({
      liquidityUsd: 40_000,
      primaryPool: null,
      info: null,
      token2022: {
        program: 'token-2022',
        permanentDelegate: '8wUyLahcTw85GWGxsXWNgPF7DEbMPH45zpkjJnxPYrNP',
        transferHookProgram: null,
        transferFeeBps: 500,
        defaultAccountFrozen: false,
        nonTransferable: false,
        rpcMintAuthority: null,
        rpcFreezeAuthority: null,
      },
    })
    const assessment = computeRiskAssessment(metrics)
    expect(assessment.score).toBe(50)
    expect(assessment.factors.map((f) => f.id)).toContain('token2022_permanent_delegate')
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

describe('uiAmountToRawAmountString (BigInt decimal safety 0..18)', () => {
  it('handles decimals 0, 1, 2, 5, 6, 9, and 18 without overflow or scientific notation', () => {
    expect(uiAmountToRawAmountString(12.75, 0)).toBe('13')
    expect(uiAmountToRawAmountString(12.75, 1)).toBe('128')
    expect(uiAmountToRawAmountString(12.75, 2)).toBe('1275')
    expect(uiAmountToRawAmountString(0.123456, 5)).toBe('12346')
    expect(uiAmountToRawAmountString(12_500_000, 5)).toBe('1250000000000')
    expect(uiAmountToRawAmountString(1000, 6)).toBe('1000000000')
    expect(uiAmountToRawAmountString(1000, 9)).toBe('1000000000000')

    const dec18 = uiAmountToRawAmountString(1000, 18)
    expect(dec18).toBe('1000000000000000000000')
    expect(dec18).not.toMatch(/[eE]/)

    // Tiny scientific notation input
    expect(uiAmountToRawAmountString(4.5e-7, 9)).toBe('450')
    // Huge scientific notation input
    expect(uiAmountToRawAmountString(1e21, 0)).toBe('1000000000000000000000')
  })
})

describe('computeExitReality & v1.0.0 forensic risk factors', () => {
  it('computes realistic haircut on deep vs thin constant-product pools', () => {
    const deep = computeExitReality(12_500_000, 0.000002, 1_000_000) // $25 into $500k sell-side
    expect(deep.spotValueUsd).toBeCloseTo(25, 4)
    expect(deep.estRealizableUsd).toBeLessThanOrEqual(deep.spotValueUsd)
    expect(deep.estHaircutPct).toBeLessThan(1)

    const thin = computeExitReality(500, 1, 1_000) // $500 into $500 sell-side depth
    expect(thin.spotValueUsd).toBeCloseTo(500, 4)
    expect(thin.sellSideDepthUsd).toBeCloseTo(500, 4)
    expect(thin.estRealizableUsd).toBeCloseTo(249.25, 2)
    expect(thin.estHaircutPct).toBeCloseTo(50.15, 1)
    expect(thin.bagVsDepthPct).toBeCloseTo(100, 1)
  })

  it('scores Token-2022 traps, LP deployer pull, and absorption risk', () => {
    const res = computeRiskAssessment({
      mintAuthorityActive: false,
      freezeAuthorityActive: false,
      top10HolderPct: 30,
      liquidityUsd: 50_000,
      poolAgeHours: 100,
      sellBuyRatio1h: 1,
      priceChange1hPct: 0,
      gtScore: 40,
      gtVerified: false,
      isHoneypot: 'no',
      developerHoldingPct: 0,
      estHaircutPct: 35,
      bagVsDepthPct: 40,
      permanentDelegateActive: true,
      transferHookActive: true,
      transferFeeBps: 750,
      deployerPulledLiquidity: true,
      topSingleWhalePct: 32,
    })

    expect(res.score).toBe(100)
    expect(res.level).toBe('CRITICAL')
    expect(res.factors.map((f) => f.id)).toEqual(
      expect.arrayContaining([
        'exit_absorption_critical',
        'token2022_permanent_delegate',
        'token2022_transfer_hook',
        'token2022_transfer_fee',
        'lp_deployer_pull',
        'single_whale_dominance',
      ]),
    )
  })
})
