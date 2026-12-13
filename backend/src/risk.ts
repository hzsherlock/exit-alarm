import {
  type AlertEvent,
  type AlertRules,
  ATTRIBUTION_TEXT,
  type ExitRealityEstimate,
  type LiquidityRemovalSummary,
  type PoolSummary,
  type RiskAssessment,
  type RiskFactor,
  type RiskLevel,
  type RiskMetrics,
  type Token2022TrapReport,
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

export function expandScientificString(input: string): string {
  const trimmed = input.trim()
  const m = /^(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(trimmed)
  if (!m) return trimmed
  const intPart = m[1]
  const fracPart = m[2] ?? ''
  const exp = Number(m[3])
  if (!Number.isFinite(exp)) return '0'
  const digits = intPart + fracPart
  const decimalPos = intPart.length + exp
  if (decimalPos <= 0) {
    return '0.' + '0'.repeat(-decimalPos) + digits
  }
  if (decimalPos >= digits.length) {
    return digits + '0'.repeat(decimalPos - digits.length)
  }
  return digits.slice(0, decimalPos) + '.' + digits.slice(decimalPos)
}

export function uiAmountToRawAmountString(uiAmount: number | string, decimals: number): string {
  const safeDecimals = Math.max(0, Math.min(18, Math.trunc(Number.isFinite(decimals) ? decimals : 0)))
  let str: string
  if (typeof uiAmount === 'number') {
    if (!Number.isFinite(uiAmount) || uiAmount <= 0) return '0'
    str = expandScientificString(uiAmount.toString())
  } else {
    str = String(uiAmount).trim()
    if (!str || str.startsWith('-')) return '0'
    str = expandScientificString(str)
  }

  const match = /^(\d+)(?:\.(\d+))?$/.exec(str)
  if (!match) return '0'

  const wholePart = match[1]
  const fracPart = match[2] ?? ''
  const paddedFrac = (fracPart + '0'.repeat(safeDecimals)).slice(0, safeDecimals)
  const combined = (wholePart + paddedFrac).replace(/^0+/, '') || '0'
  const roundDigit = fracPart.length > safeDecimals ? fracPart[safeDecimals] : '0'
  let raw = BigInt(combined)
  if (roundDigit >= '5') {
    raw += 1n
  }
  return raw.toString()
}

export function computeExitReality(
  uiBalance: number,
  priceUsd: number,
  poolReserveUsd: number,
): ExitRealityEstimate {
  const rawSpot = uiBalance * priceUsd
  const spotValueUsd = Number.isFinite(rawSpot) && uiBalance > 0 && priceUsd > 0 ? rawSpot : 0
  const sellSideDepthUsd =
    Number.isFinite(poolReserveUsd) && poolReserveUsd > 0 ? poolReserveUsd / 2 : 0

  if (spotValueUsd <= 0) {
    return {
      spotValueUsd: 0,
      sellSideDepthUsd,
      estRealizableUsd: 0,
      estHaircutPct: 0,
      bagVsDepthPct: 0,
    }
  }
  if (sellSideDepthUsd <= 0) {
    return {
      spotValueUsd,
      sellSideDepthUsd: 0,
      estRealizableUsd: 0,
      estHaircutPct: 100,
      bagVsDepthPct: 100,
    }
  }

  const estRealizableUsd = Math.min(
    spotValueUsd,
    Math.max(0, ((sellSideDepthUsd * spotValueUsd) / (sellSideDepthUsd + spotValueUsd)) * 0.997),
  )
  const estHaircutPct = Math.min(
    100,
    Math.max(0, ((spotValueUsd - estRealizableUsd) / spotValueUsd) * 100),
  )
  const bagVsDepthPct = (spotValueUsd / Math.max(sellSideDepthUsd, 1)) * 100

  return {
    spotValueUsd,
    sellSideDepthUsd,
    estRealizableUsd,
    estHaircutPct,
    bagVsDepthPct,
  }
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

  if ((metrics.estHaircutPct ?? 0) >= 25 || (metrics.bagVsDepthPct ?? 0) >= 25) {
    rawScore += 20
    factors.push({
      id: 'exit_absorption_critical',
      label: `Severe exit haircut (-${(metrics.estHaircutPct ?? 25).toFixed(1)}% vs spot)`,
      points: 20,
      severity: 'danger',
      explanation:
        'Your position is large relative to sell-side pool depth; exiting now incurs severe AMM price impact.',
    })
  } else if ((metrics.estHaircutPct ?? 0) >= 10 || (metrics.bagVsDepthPct ?? 0) >= 10) {
    rawScore += 10
    factors.push({
      id: 'exit_absorption_warning',
      label: `Elevated exit slippage (-${(metrics.estHaircutPct ?? 10).toFixed(1)}% haircut)`,
      points: 10,
      severity: 'warning',
      explanation:
        'Exiting your full bag into current pool depth will incur double-digit slippage.',
    })
  }

  if (metrics.nonTransferable === true) {
    rawScore += 35
    factors.push({
      id: 'token2022_non_transferable',
      label: 'Token-2022 Non-Transferable trap',
      points: 35,
      severity: 'danger',
      explanation: 'Soulbound/non-transferable extension prevents selling or transferring tokens.',
    })
  }

  if (metrics.defaultAccountFrozen === true) {
    rawScore += 30
    factors.push({
      id: 'token2022_default_frozen',
      label: 'Token-2022 Default Account Frozen trap',
      points: 30,
      severity: 'danger',
      explanation: 'New token accounts initialize frozen by default, blocking DEX exits.',
    })
  }

  if (metrics.permanentDelegateActive === true) {
    if (isEstablishedVerified) {
      rawScore += 10
      factors.push({
        id: 'token2022_permanent_delegate',
        label: 'Regulated Token-2022 Permanent Delegate active',
        points: 10,
        severity: 'warning',
        explanation: 'Issuer retains Token-2022 permanent delegate authority.',
      })
    } else {
      rawScore += 30
      factors.push({
        id: 'token2022_permanent_delegate',
        label: 'Token-2022 Permanent Delegate active (seizure authority)',
        points: 30,
        severity: 'danger',
        explanation:
          'Permanent delegate can transfer or burn tokens from any holder wallet without approval.',
      })
    }
  }

  if (metrics.transferHookActive === true) {
    rawScore += 20
    factors.push({
      id: 'token2022_transfer_hook',
      label: 'Token-2022 custom Transfer Hook attached',
      points: 20,
      severity: 'danger',
      explanation:
        'Arbitrary program executes on every transfer and can selectively block DEX sells.',
    })
  }

  if (typeof metrics.transferFeeBps === 'number' && metrics.transferFeeBps > 0) {
    if (metrics.transferFeeBps >= 500) {
      rawScore += 20
      factors.push({
        id: 'token2022_transfer_fee',
        label: `High Token-2022 transfer tax (${(metrics.transferFeeBps / 100).toFixed(2)}%)`,
        points: 20,
        severity: 'danger',
        explanation: 'Protocol-enforced Token-2022 transfer fee taxes every sell.',
      })
    } else {
      rawScore += 8
      factors.push({
        id: 'token2022_transfer_fee',
        label: `Token-2022 transfer fee (${(metrics.transferFeeBps / 100).toFixed(2)}%)`,
        points: 8,
        severity: 'warning',
        explanation: 'Token-2022 transfer fee applies to transfers and DEX swaps.',
      })
    }
  }

  if (metrics.deployerPulledLiquidity === true) {
    rawScore += 30
    factors.push({
      id: 'lp_deployer_pull',
      label: 'Deployer pulled DEX liquidity (24h)',
      points: 30,
      severity: 'danger',
      explanation:
        'CoinGecko onchain LP events confirm the token creator removed pool liquidity in the last 24 hours.',
    })
  } else if (
    (metrics.lpRemovals24hCount ?? 0) > 0 &&
    (metrics.lpRemoved24hUsd ?? 0) >= Math.max(1_000, (metrics.liquidityUsd ?? 0) * 0.15)
  ) {
    rawScore += 20
    factors.push({
      id: 'lp_removal_spike',
      label: `Active 24h LP withdrawals ($${Math.round(metrics.lpRemoved24hUsd ?? 0).toLocaleString('en-US')} pulled)`,
      points: 20,
      severity: 'danger',
      explanation:
        'Significant liquidity was withdrawn from the primary DEX pool over the past 24 hours.',
    })
  }

  if (
    !isEstablishedVerified &&
    typeof metrics.topSingleWhalePct === 'number' &&
    metrics.topSingleWhalePct >= 25
  ) {
    rawScore += 15
    factors.push({
      id: 'single_whale_dominance',
      label: `Single whale holds ${metrics.topSingleWhalePct.toFixed(1)}% of supply`,
      points: 15,
      severity: 'danger',
      explanation: 'One wallet controls at least a quarter of total token supply.',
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

export interface TokenRiskTelemetryInput {
  liquidityUsd: number
  primaryPool: PoolSummary | null
  info: {
    mintAuthority: string
    freezeAuthority: string
    top10Pct: number | null
    gtScore: number | null
    gtVerified: boolean
    isHoneypot: string
    developerHoldingPct: number | null
  } | null
  token2022?: Token2022TrapReport | null
  liquidityEvents?: LiquidityRemovalSummary | null
  topSingleWhalePct?: number | null
  bagVsDepthPct?: number | null
  estHaircutPct?: number | null
}

export function buildTokenRiskMetrics(input: TokenRiskTelemetryInput): RiskMetrics {
  const {
    liquidityUsd,
    primaryPool,
    info,
    token2022,
    liquidityEvents,
    topSingleWhalePct = null,
    bagVsDepthPct = null,
    estHaircutPct = null,
  } = input

  const sellBuyRatio1h =
    primaryPool && primaryPool.buys1h > 0 ? primaryPool.sells1h / primaryPool.buys1h : null

  const mintAuthorityActive =
    info && info.mintAuthority !== 'unknown'
      ? info.mintAuthority === 'yes'
      : token2022 && token2022.program !== 'unknown'
        ? token2022.rpcMintAuthority !== null
        : null

  const freezeAuthorityActive =
    info && info.freezeAuthority !== 'unknown'
      ? info.freezeAuthority === 'yes'
      : token2022 && token2022.program !== 'unknown'
        ? token2022.rpcFreezeAuthority !== null
        : null

  return {
    mintAuthorityActive,
    freezeAuthorityActive,
    top10HolderPct: info?.top10Pct ?? null,
    liquidityUsd,
    poolAgeHours: primaryPool?.poolAgeHours ?? null,
    sellBuyRatio1h,
    buys1h: primaryPool?.buys1h ?? null,
    sells1h: primaryPool?.sells1h ?? null,
    priceChange1hPct: primaryPool?.priceChange1hPct ?? null,
    gtScore: info?.gtScore ?? null,
    gtVerified: info ? info.gtVerified : null,
    isHoneypot: info?.isHoneypot ?? null,
    developerHoldingPct: info?.developerHoldingPct ?? null,
    bagVsDepthPct,
    estHaircutPct,
    lpRemoved24hUsd: liquidityEvents?.supported ? liquidityEvents.removed24hUsd : null,
    lpRemovals24hCount: liquidityEvents?.supported ? liquidityEvents.removals24hCount : null,
    deployerPulledLiquidity: liquidityEvents?.supported
      ? liquidityEvents.deployerPulledLiquidity
      : null,
    permanentDelegateActive: token2022 ? token2022.permanentDelegate !== null : null,
    transferHookActive: token2022 ? token2022.transferHookProgram !== null : null,
    transferFeeBps: token2022?.transferFeeBps ?? null,
    defaultAccountFrozen: token2022?.defaultAccountFrozen ?? null,
    nonTransferable: token2022?.nonTransferable ?? null,
    topSingleWhalePct,
  }
}

const ALERT_COOLDOWN_MS = 60 * 60_000
const COOLDOWN_ESCALATION_DELTA = 15

export function evaluateAlertTriggersWithCooldown(params: {
  owner: string
  previous: TokenSnapshot | null
  current: TokenSnapshot
  priceChange1hPct: number | null
  rules: AlertRules
}): {
  event: AlertEvent | null
  nextLastAlertAtByKind: Record<string, { at: string; riskScore: number }>
} {
  const { owner, previous, current, priceChange1hPct, rules } = params
  const prevHistory = previous?.lastAlertAtByKind ?? {}
  const nextHistory: Record<string, { at: string; riskScore: number }> = { ...prevHistory }

  if (!rules.enabled || rules.mutedMints?.includes(current.mint)) {
    return { event: null, nextLastAlertAtByKind: nextHistory }
  }

  const nowMs = Number.isFinite(Date.parse(current.capturedAt))
    ? Date.parse(current.capturedAt)
    : Date.now()
  const nowIso = new Date(nowMs).toISOString()

  const candidates: Array<{ kind: string; text: string; critical: boolean }> = []

  if (previous && previous.liquidityUsd > 0) {
    const liqDropPct = ((previous.liquidityUsd - current.liquidityUsd) / previous.liquidityUsd) * 100
    if (liqDropPct >= rules.liquidityDropPct) {
      candidates.push({
        kind: 'liquidity_drop',
        text: `Liquidity dropped ${liqDropPct.toFixed(1)}% since last check`,
        critical: true,
      })
    }
  }

  if (priceChange1hPct !== null && priceChange1hPct <= -Math.abs(rules.priceDrop1hPct)) {
    candidates.push({
      kind: 'price_drop_1h',
      text: `Price plunged ${priceChange1hPct.toFixed(1)}% in the last 1h`,
      critical: true,
    })
  }

  if (
    previous &&
    previous.top10HolderPct !== null &&
    current.top10HolderPct !== null &&
    previous.top10HolderPct - current.top10HolderPct >= rules.topHolderDropPct
  ) {
    const soldPct = previous.top10HolderPct - current.top10HolderPct
    candidates.push({
      kind: 'top_holder_drop',
      text: `Top holders reduced supply share by ${soldPct.toFixed(1)}%`,
      critical: true,
    })
  }

  const floorPrice = rules.priceThresholds?.[current.mint]
  if (
    typeof floorPrice === 'number' &&
    floorPrice > 0 &&
    current.priceUsd <= floorPrice &&
    (!previous || previous.priceUsd > floorPrice)
  ) {
    candidates.push({
      kind: 'price_floor',
      text: `Price ${formatAlertUsdPrice(current.priceUsd)} crossed floor ${formatAlertUsdPrice(floorPrice)}`,
      critical: false,
    })
  }

  if (current.riskScore >= rules.maxRiskScore && (!previous || previous.riskScore < rules.maxRiskScore)) {
    candidates.push({
      kind: 'risk_score',
      text: `Risk score jumped to ${current.riskScore}/100`,
      critical: current.riskScore >= 70,
    })
  }

  const fired = candidates.filter((cand) => {
    const last = prevHistory[cand.kind]
    if (!last) return true
    const lastMs = Date.parse(last.at)
    if (!Number.isFinite(lastMs)) return true
    if (nowMs - lastMs >= ALERT_COOLDOWN_MS) return true
    return current.riskScore - last.riskScore >= COOLDOWN_ESCALATION_DELTA
  })

  if (fired.length === 0) {
    return { event: null, nextLastAlertAtByKind: nextHistory }
  }

  let severity: 'warning' | 'critical' = 'warning'
  const reasons: string[] = []
  for (const item of fired) {
    reasons.push(item.text)
    if (item.critical) severity = 'critical'
    nextHistory[item.kind] = { at: nowIso, riskScore: current.riskScore }
  }

  return {
    nextLastAlertAtByKind: nextHistory,
    event: {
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
    },
  }
}

export function evaluateAlertTriggers(params: {
  owner: string
  previous: TokenSnapshot | null
  current: TokenSnapshot
  priceChange1hPct: number | null
  rules: AlertRules
}): AlertEvent | null {
  return evaluateAlertTriggersWithCooldown(params).event
}
