import { NativeModules, Platform } from 'react-native'
import type { PortfolioResponse } from './types'
import { formatUsdCompact } from './ui/format'

interface ExitAlarmWidgetNativeModule {
  updateWidget?: (
    totalUsdFormatted: string,
    highestRiskScore: number,
    highestRiskSymbol: string,
    highestRiskLevel: string,
    tokenCount: number,
    updatedLabel: string,
  ) => void
}

export function syncAndroidHomeWidget(portfolio: PortfolioResponse | undefined) {
  if (Platform.OS !== 'android' || !portfolio) return
  const mod = NativeModules.ExitAlarmWidget as ExitAlarmWidgetNativeModule | undefined
  if (!mod?.updateWidget) return

  const topThreat = portfolio.tokens[0]
  try {
    mod.updateWidget(
      formatUsdCompact(portfolio.totalUsdValue),
      portfolio.highestRiskScore,
      topThreat?.symbol ?? 'ALL SAFE',
      topThreat?.risk.level ?? 'LOW',
      portfolio.tokens.length,
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    )
  } catch {
    // Non-fatal: widget may not be pinned on home screen yet
  }
}
