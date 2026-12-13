import { NativeModules, Platform } from 'react-native'
import { $apiBaseUrl, getWalletAuthToken, rememberActiveOwner } from './store'
import type { PortfolioResponse } from './types'
import { formatUsdCompact } from './ui/format'

export interface BackgroundMonitorStatus {
  enabled: boolean
  owner: string
  lastCheckAt: string
  lastCheckStatus: string
  lastAlertId: string
}

interface ExitAlarmWidgetNativeModule {
  updateWidget?: (
    totalUsdFormatted: string,
    highestRiskScore: number,
    highestRiskSymbol: string,
    highestRiskLevel: string,
    tokenCount: number,
    updatedLabel: string,
    highestRiskMint: string,
    criticalCount: number,
    demoMode: boolean,
  ) => void
  configureBackgroundMonitor?: (
    apiBaseUrl: string,
    owner: string,
    demoMode: boolean,
    enabled: boolean,
    authToken: string,
  ) => void
  scheduleBackgroundCheckNow?: (delaySeconds: number) => void
  getBackgroundMonitorStatus?: () => Promise<BackgroundMonitorStatus>
  getSharedIntentText?: () => Promise<string>
  clearSharedIntentText?: () => void
  getClipboardText?: () => Promise<string>
}

function getNativeModule(): ExitAlarmWidgetNativeModule | undefined {
  if (Platform.OS !== 'android') return undefined
  return NativeModules.ExitAlarmWidget as ExitAlarmWidgetNativeModule | undefined
}

export function syncAndroidHomeWidget(portfolio: PortfolioResponse | undefined) {
  if (!portfolio) return
  const mod = getNativeModule()
  if (!mod?.updateWidget) return

  const topThreat = portfolio.tokens[0]
  const highestRiskMint = portfolio.highestRiskMint ?? topThreat?.mint ?? ''
  const criticalCount =
    portfolio.criticalCount ?? portfolio.tokens.filter((t) => t.risk.score >= 70).length
  const isDemoMode = portfolio.mode === 'demo-watchlist'
  try {
    mod.updateWidget(
      formatUsdCompact(portfolio.totalUsdValue),
      portfolio.highestRiskScore,
      topThreat?.symbol ?? 'ALL SAFE',
      topThreat?.risk.level ?? 'LOW',
      portfolio.tokens.length,
      new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      highestRiskMint,
      criticalCount,
      isDemoMode,
    )
  } catch {
    // Non-fatal: widget may not be pinned on home screen yet
  }
}

export function configureAndroidBackgroundMonitor(params: {
  owner: string
  demoMode: boolean
  enabled: boolean
  authToken?: string
}) {
  rememberActiveOwner(params.owner)
  const mod = getNativeModule()
  if (!mod?.configureBackgroundMonitor) return
  try {
    const apiBase = $apiBaseUrl.get().replace(/\/+$/, '')
    const token =
      params.authToken ??
      (params.owner === 'demo-watchlist' ? '' : (getWalletAuthToken(params.owner) ?? ''))
    mod.configureBackgroundMonitor(apiBase, params.owner, params.demoMode, params.enabled, token)
  } catch {
    // Non-fatal on unsupported runtimes
  }
}

export function scheduleAndroidBackgroundWakeup(delaySeconds = 10): boolean {
  const mod = getNativeModule()
  if (!mod?.scheduleBackgroundCheckNow) return false
  try {
    mod.scheduleBackgroundCheckNow(delaySeconds)
    return true
  } catch {
    return false
  }
}

export async function getAndroidBackgroundMonitorStatus(): Promise<BackgroundMonitorStatus | null> {
  const mod = getNativeModule()
  if (!mod?.getBackgroundMonitorStatus) return null
  try {
    return await mod.getBackgroundMonitorStatus()
  } catch {
    return null
  }
}

export async function getAndroidSharedIntentText(): Promise<string> {
  const mod = getNativeModule()
  if (!mod?.getSharedIntentText) return ''
  try {
    return (await mod.getSharedIntentText()) || ''
  } catch {
    return ''
  }
}

export function clearAndroidSharedIntentText(): void {
  const mod = getNativeModule()
  if (!mod?.clearSharedIntentText) return
  try {
    mod.clearSharedIntentText()
  } catch {
    // Non-fatal
  }
}

export async function getAndroidClipboardText(): Promise<string> {
  const mod = getNativeModule()
  if (!mod?.getClipboardText) return ''
  try {
    return (await mod.getClipboardText()) || ''
  } catch {
    return ''
  }
}
