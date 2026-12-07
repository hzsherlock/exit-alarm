import {
  type AlertEvent,
  type AlertRules,
  ATTRIBUTION_TEXT,
  type RiskAssessment,
  type RiskFactor,
  type RiskLevel,
  type RiskMetrics,
  type TokenSnapshot,
} from './types'

const SUBSCRIPT_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'] as const

function toSubscript(num: number): string {
  return String(num)
    .split('')
    .map((ch) => SUBSCRIPT_DIGITS[Number(ch)] ?? ch)
    .join('')
}

export function formatAlertUsdPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return '$0.00'
  if (price >= 1) {
    return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }
  if (price >= 0.01) return `$${price.toFixed(4)}`
  if (price >= 0.0001) return `$${price.toFixed(6).replace(/0+$/, '')}`

  const fixed = price.toFixed(14)
  const match = /^0\.(0+)([1-9]\d*)/.exec(fixed)
  if (!match) return `$${price.toFixed(8)}`

  const zeroCount = match[1].length
  const sigDigits = match[2].slice(0, 3)

  if (zeroCount <= 5) {
    return `$0.${'0'.repeat(zeroCount)}${sigDigits}`
  }

  return `$0.0${toSubscript(zeroCount)}${sigDigits}`
}

export function scoreToRiskLevel(score: number): RiskLevel {
  if (score >= 70) return 'CRITICAL'
  if (score >= 45) return 'HIGH'
  if (score >= 20) return 'MEDIUM'
  return 'LOW'
}

export function computeRiskAssessment(metrics: RiskMetrics): RiskAssessment {
  const factors: RiskFactor[] = []
  let rawScore = 0

  const isEstablishedVerified =
    metrics.gtVerified === true &&
    (metrics.liquidityUsd ?? 0) >= 250_000 &&
    (metrics.poolAgeHours === null || metrics.poolAgeHours >= 168)

  if (metrics.mintAuthorityActive === true) {
    rawScore += 25
    factors.push({
      id: 'mint_authority',
      label: 'Mint authority not renounced',
      points: 25,
      severity: 'danger',
      explanation:
        'The token creator can still mint unlimited supply at any time, diluting holders to zero.',
    })
  } else if (metrics.mintAuthorityActive === false) {
    factors.push({
      id: 'mint_authority_ok',
      label: 'Mint authority renounced',
      points: 0,
      severity: 'info',
      explanation: 'No new tokens can be minted by the deployer.',
    })
  }

  if (metrics.freezeAuthorityActive === true) {
    rawScore += 15
    factors.push({
      id: 'freeze_authority',
      label: 'Freeze authority active',
      points: 15,
      severity: 'danger',
      explanation:
        'An authority can freeze your token account and block you from selling or exiting.',
    })
  }

  if (metrics.top10HolderPct !== null) {
    if (metrics.top10HolderPct > 80) {
      rawScore += 25
      factors.push({
        id: 'top10_extreme',
        label: `Extreme whale concentration (${metrics.top10HolderPct.toFixed(1)}%)`,
        points: 25,
        severity: 'danger',
        explanation:
          'Top 10 wallets control over 80% of supply. A single dump can drain pool liquidity.',
      })
    } else if (metrics.top10HolderPct > 50) {
      if (isEstablishedVerified && metrics.top10HolderPct <= 70) {
        factors.push({
          id: 'top10_protocol_verified',
          label: `Verified protocol treasury distribution (${metrics.top10HolderPct.toFixed(1)}%)`,
          points: 0,
          severity: 'info',
          explanation:
            'CoinGecko-verified asset with deep DEX liquidity; top accounts reflect protocol treasury or exchange custody.',
        })
      } else {
        rawScore += 15
        factors.push({
          id: 'top10_high',
          label: `High top-10 holder share (${metrics.top10HolderPct.toFixed(1)}%)`,
          points: 15,
          severity: 'warning',
          explanation:
            'Top 10 wallets hold more than half of the supply, increasing coordinated dump risk.',
        })
      }
    }
  } else if (metrics.poolAgeHours !== null && metrics.poolAgeHours < 24) {
    rawScore += 15
    factors.push({
      id: 'unindexed_holders',
      label: 'Opaque holder distribution (unindexed new launch)',
      points: 15,
      severity: 'warning',
      explanation:
        'Token launched too recently for verified holder distribution indexing — hidden insider wallet clusters possible.',
    })
  }

  if (metrics.liquidityUsd !== null) {
    if (metrics.liquidityUsd < 5_000) {
      rawScore += 25
      factors.push({
        id: 'micro_liquidity',
        label: `Critical micro-liquidity ($${Math.round(metrics.liquidityUsd).toLocaleString('en-US')})`,
        points: 25,
        severity: 'danger',
        explanation:
          'Pool holds under $5,000 in reserves — a single small sell order causes severe slippage or total exit failure.',
      })
    } else if (metrics.liquidityUsd < 25_000) {
      rawScore += 15
      factors.push({
        id: 'low_liquidity',
        label: `Thin DEX liquidity ($${Math.round(metrics.liquidityUsd).toLocaleString('en-US')})`,
        points: 15,
        severity: 'warning',
        explanation:
          'Pools under $25,000 experience high slippage and are vulnerable to rapid liquidity pulls.',
      })
    }
  }

  if (metrics.poolAgeHours !== null) {
    if (metrics.poolAgeHours < 1) {
      rawScore += 20
      const mins = Math.max(1, Math.round(metrics.poolAgeHours * 60))
      factors.push({
        id: 'ultra_fresh_pool',
        label: `Ultra-fresh launch (${mins}m old)`,
        points: 20,
        severity: 'danger',
        explanation:
          'Pools under 1 hour old carry extreme sniper and instant-rug risk on Solana launchpads.',
      })
    } else if (metrics.poolAgeHours < 24) {
      rawScore += 12
      factors.push({
        id: 'fresh_pool',
        label: `Fresh pool (${metrics.poolAgeHours.toFixed(1)}h old)`,
        points: 12,
        severity: 'warning',
        explanation:
          'Pools younger than 24 hours have the highest historical rug-pull frequency on Solana.',
      })
    }
  }

  if (
    !isEstablishedVerified &&
    metrics.gtVerified === false &&
    (metrics.gtScore === null || metrics.gtScore < 50)
  ) {
    rawScore += 10
    factors.push({
      id: 'unverified_contract',
      label: 'Unverified token metadata & low trust score',
      points: 10,
      severity: 'warning',
      explanation: 'Token is not verified on CoinGecko and lacks established trust telemetry.',
    })
  }

  const zeroBuySellFlow =
    metrics.buys1h === 0 && typeof metrics.sells1h === 'number' && metrics.sells1h > 0

  if (zeroBuySellFlow) {
    const sellsCount = metrics.sells1h as number
    if (sellsCount >= 3) {
      rawScore += 15
      factors.push({
        id: 'sell_pressure',
        label: `Heavy 1h sell pressure (100% sell flow — ${sellsCount} sells, 0 buys in 1h)`,
        points: 15,
        severity: 'danger',
        explanation:
          'All recorded transactions in the last hour were sells with zero buys, indicating one-sided exit flow.',
      })
    } else {
      rawScore += 8
      factors.push({
        id: 'elevated_sells',
        label: `100% sell flow (${sellsCount} sell${sellsCount > 1 ? 's' : ''}, 0 buys in 1h)`,
        points: 8,
        severity: 'warning',
        explanation: 'Only sell transactions were recorded in the last hour with zero buys.',
      })
    }
  } else if (metrics.sellBuyRatio1h !== null) {
    if (metrics.sellBuyRatio1h > 2) {
      rawScore += 15
      factors.push({
        id: 'sell_pressure',
        label: `Heavy 1h sell pressure (${metrics.sellBuyRatio1h.toFixed(1)}x sells/buys)`,
        points: 15,
        severity: 'danger',
        explanation:
          'More than twice as many sells as buys in the last hour indicates accelerating exit flow.',
      })
    } else if (metrics.sellBuyRatio1h > 1.4) {
      rawScore += 8
      factors.push({
        id: 'elevated_sells',
        label: `Elevated 1h sell ratio (${metrics.sellBuyRatio1h.toFixed(1)}x sells/buys)`,
        points: 8,
        severity: 'warning',
        explanation: 'Sell transactions noticeably outnumber buys over the past hour.',
      })
    }
  }

  if (metrics.priceChange1hPct !== null) {
    if (metrics.priceChange1hPct < -30) {
      rawScore += 20
      factors.push({
        id: 'price_crash_1h',
        label: `Sharp 1h crash (${metrics.priceChange1hPct.toFixed(1)}%)`,
        points: 20,
        severity: 'danger',
        explanation:
          'Price dropped over 30% in the past hour — active whale dump or liquidity drain in progress.',
      })
    } else if (metrics.priceChange1hPct < -15) {
      rawScore += 10
      factors.push({
        id: 'price_drop_1h',
        label: `1h drawdown (${metrics.priceChange1hPct.toFixed(1)}%)`,
        points: 10,
        severity: 'warning',
        explanation: 'Significant downward momentum over the last 60 minutes.',
      })
    }
  }

  if (metrics.isHoneypot === 'yes') {
    rawScore += 25
    factors.push({
      id: 'honeypot',
      label: 'Honeypot flag detected',
      points: 25,
      severity: 'danger',
      explanation: 'Onchain security telemetry flagged this token as a potential honeypot.',
    })
  }

  const score = Math.min(100, Math.max(0, Math.round(rawScore)))
  const level = scoreToRiskLevel(score)

  const dangerFactors = factors.filter((f) => f.points > 0)
  const summary =
    dangerFactors.length === 0
      ? 'No major rug-pull red flags detected from live onchain telemetry.'
      : `${dangerFactors.length} risk signal${dangerFactors.length > 1 ? 's' : ''} detected: ${dangerFactors
          .slice(0, 2)
          .map((f) => f.label)
          .join(' • ')}.`

  return {
    score,
    level,
    summary,
    factors,
    metrics,
  }
}

export function evaluateAlertTriggers(params: {
  owner: string
  previous: TokenSnapshot | null
  current: TokenSnapshot
  priceChange1hPct: number | null
  rules: AlertRules
}): AlertEvent | null {
  const { owner, previous, current, priceChange1hPct, rules } = params
  if (!rules.enabled) return null
  if (rules.mutedMints?.includes(current.mint)) return null

  const reasons: string[] = []
  let severity: 'warning' | 'critical' = 'warning'

  if (previous && previous.liquidityUsd > 0) {
    const liqDropPct = ((previous.liquidityUsd - current.liquidityUsd) / previous.liquidityUsd) * 100
    if (liqDropPct >= rules.liquidityDropPct) {
      reasons.push(`Liquidity dropped ${liqDropPct.toFixed(1)}% since last check`)
      severity = 'critical'
    }
  }

  if (priceChange1hPct !== null && priceChange1hPct <= -Math.abs(rules.priceDrop1hPct)) {
    reasons.push(`Price plunged ${priceChange1hPct.toFixed(1)}% in the last 1h`)
    severity = 'critical'
  }

  if (
    previous &&
    previous.top10HolderPct !== null &&
    current.top10HolderPct !== null &&
    previous.top10HolderPct - current.top10HolderPct >= rules.topHolderDropPct
  ) {
    const soldPct = previous.top10HolderPct - current.top10HolderPct
    reasons.push(`Top holders reduced supply share by ${soldPct.toFixed(1)}%`)
    severity = 'critical'
  }

  const floorPrice = rules.priceThresholds?.[current.mint]
  if (typeof floorPrice === 'number' && floorPrice > 0 && current.priceUsd <= floorPrice) {
    reasons.push(
      `Price ${formatAlertUsdPrice(current.priceUsd)} crossed floor ${formatAlertUsdPrice(floorPrice)}`,
    )
  }

  if (current.riskScore >= rules.maxRiskScore && (!previous || previous.riskScore < rules.maxRiskScore)) {
    reasons.push(`Risk score jumped to ${current.riskScore}/100`)
    if (current.riskScore >= 70) severity = 'critical'
  }

  if (reasons.length === 0) return null

  return {
    id: crypto.randomUUID(),
    owner,
    mint: current.mint,
    symbol: current.symbol,
    severity,
    title:
      severity === 'critical'
        ? `RUG ALARM: ${current.symbol} (${current.riskScore}/100)`
        : `Risk Alert: ${current.symbol} (${current.riskScore}/100)`,
    body: `${reasons.join('. ')}. Tap to exit to USDC. (${ATTRIBUTION_TEXT})`,
    reason: reasons.join(' • '),
    riskScore: current.riskScore,
    priceUsd: current.priceUsd,
    liquidityUsd: current.liquidityUsd,
    triggeredAt: new Date().toISOString(),
    attribution: ATTRIBUTION_TEXT,
  }
}
