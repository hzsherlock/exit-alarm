const SUBSCRIPT_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'] as const

function toSubscript(num: number): string {
  return String(num)
    .split('')
    .map((ch) => SUBSCRIPT_DIGITS[Number(ch)] ?? ch)
    .join('')
}

export function asciiUpper(text: string): string {
  return text.replace(/i/g, 'I').replace(/ı/g, 'I').toUpperCase()
}

export function formatPriceUsd(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return '$0.00'
  if (price >= 1) {
    return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }
  if (price >= 0.01) return `$${price.toFixed(4)}`
  if (price >= 0.0001) return `$${price.toFixed(6).replace(/0+$/, '')}`

  // Count leading zeros after "0."
  const fixed = price.toFixed(14)
  const match = /^0\.(0+)([1-9]\d*)/.exec(fixed)
  if (!match) return `$${price.toFixed(8)}`

  const zeroCount = match[1].length
  const sigDigits = match[2].slice(0, 3)

  // Up to 5 leading zeros (e.g. BONK $0.00000189): show clean decimal without scientific notation
  if (zeroCount <= 5) {
    return `$0.${'0'.repeat(zeroCount)}${sigDigits}`
  }

  // 6+ leading zeros: DEX subscript notation ($0.0₆797)
  return `$0.0${toSubscript(zeroCount)}${sigDigits}`
}

export function formatUsdCompact(value: number): string {
  if (!Number.isFinite(value)) return '$0'
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`
  return `$${value.toFixed(2)}`
}

export function formatPercent(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—'
  const sign = pct > 0 ? '+' : ''
  return `${sign}${pct.toFixed(1)}%`
}

export function formatTokenBalance(amount: number): string {
  if (!Number.isFinite(amount)) return '0'
  if (amount >= 1_000_000) return `${(amount / 1_000_000).toFixed(2)}M`
  if (amount >= 10_000) return `${(amount / 1_000).toFixed(1)}K`
  if (amount >= 1) return amount.toLocaleString('en-US', { maximumFractionDigits: 2 })
  return amount.toFixed(4)
}

export function riskColorHex(score: number): string {
  if (score >= 70) return '#EF4444' // Red - CRITICAL
  if (score >= 45) return '#F97316' // Orange - HIGH
  if (score >= 20) return '#EAB308' // Amber - MEDIUM
  return '#22C55E' // Green - LOW
}
