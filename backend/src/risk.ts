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

export function scoreToRiskLevel(score: number): RiskLevel {
  if (score >= 70) return 'CRITICAL'
  if (score >= 45) return 'HIGH'
  if (score >= 20) return 'MEDIUM'
  return 'LOW'
}

export function computeRiskAssessment(metrics: RiskMetrics): RiskAssessment {
  const factors: RiskFactor[] = []
  let rawScore = 0

  if (metrics.mintAuthorityActive === true) {
    rawScore += 20
    factors.push({
      id: 'mint_authority',
      label: 'Mint authority not renounced',
      points: 20,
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

  if (metrics.liquidityUsd !== null && metrics.liquidityUsd < 10_000) {
    rawScore += 15
    factors.push({
      id: 'low_liquidity',
      label: `Thin DEX liquidity ($${Math.round(metrics.liquidityUsd).toLocaleString('en-US')})`,
      points: 15,
      severity: 'danger',
      explanation:
        'Pools under $10,000 experience severe slippage and are vulnerable to rapid liquidity pulls.',
    })
  }

  if (metrics.poolAgeHours !== null && metrics.poolAgeHours < 24) {
    rawScore += 10
    const ageText =
      metrics.poolAgeHours < 1
        ? `${Math.max(1, Math.round(metrics.poolAgeHours * 60))}m`
        : `${metrics.poolAgeHours.toFixed(1)}h`
    factors.push({
      id: 'fresh_pool',
      label: `Fresh pool (${ageText} old)`,
      points: 10,
      severity: 'warning',
      explanation:
        'Pools younger than 24 hours have the highest historical rug-pull frequency on Solana.',
    })
  }

  if (metrics.sellBuyRatio1h !== null && metrics.sellBuyRatio1h > 2) {
    rawScore += 10
    factors.push({
      id: 'sell_pressure',
      label: `Heavy 1h sell pressure (${metrics.sellBuyRatio1h.toFixed(1)}x sells/buys)`,
      points: 10,
      severity: 'warning',
      explanation:
        'More than twice as many sells as buys in the last hour indicates accelerating exit flow.',
    })
  }

  if (metrics.priceChange1hPct !== null && metrics.priceChange1hPct < -30) {
    rawScore += 15
    factors.push({
      id: 'price_crash_1h',
      label: `Sharp 1h drawdown (${metrics.priceChange1hPct.toFixed(1)}%)`,
      points: 15,
      severity: 'danger',
      explanation:
        'Price dropped over 30% in the past hour — potential whale exit or liquidity drain in progress.',
    })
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
    reasons.push(`Price $${current.priceUsd.toPrecision(4)} crossed floor $${floorPrice}`)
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
