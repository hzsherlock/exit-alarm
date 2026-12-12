import { atom } from 'nanostores'
import { NativeModules, Platform } from 'react-native'
import { createMMKV } from 'react-native-mmkv'
import type { AlertEvent, AlertRules, SavedExitReceipt } from './types'

const storage = createMMKV({ id: 'exit-alarm-prefs' })

const KEY_DEMO_MODE = 'alarm:demoMode'
const KEY_API_BASE_URL = 'alarm:apiBaseUrl'
const KEY_ALERT_RULES = 'alarm:alertRules'
const KEY_LOCAL_ALERTS = 'alarm:localAlerts'
const KEY_SEEKER_PRO = 'alarm:seekerProVerified'
const KEY_SEEKER_PRO_MAP = 'alarm:seekerProByWallet'
const KEY_EXIT_RECEIPTS = 'alarm:savedExitReceipts'
const KEY_ACTIVE_OWNER = 'alarm:activeOwner'

export const DEFAULT_ALERT_RULES: AlertRules = {
  enabled: true,
  maxRiskScore: 65,
  liquidityDropPct: 40,
  priceDrop1hPct: 25,
  topHolderDropPct: 5,
  priceThresholds: {},
  mutedMints: [],
  watchedMints: [],
}

const DEFAULT_PROD_API_URL = 'https://exit-alarm-api.exit-alarm-eymen.workers.dev'

function resolveDefaultApiBaseUrl(): string {
  const saved = storage.getString(KEY_API_BASE_URL)?.trim()
  if (saved) return saved
  const envUrl = process.env.EXPO_PUBLIC_API_BASE_URL?.trim()
  if (envUrl) return envUrl
  return DEFAULT_PROD_API_URL
}

function loadJson<T>(key: string, fallback: T): T {
  const raw = storage.getString(key)
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export const $demoMode = atom<boolean>(storage.getBoolean(KEY_DEMO_MODE) ?? false)
export const $apiBaseUrl = atom<string>(resolveDefaultApiBaseUrl())
export const $alertRules = atom<AlertRules>({
  ...DEFAULT_ALERT_RULES,
  ...loadJson<Partial<AlertRules>>(KEY_ALERT_RULES, {}),
})
export const $localAlerts = atom<AlertEvent[]>(loadJson<AlertEvent[]>(KEY_LOCAL_ALERTS, []))
export const $seekerProVerified = atom<boolean>(storage.getBoolean(KEY_SEEKER_PRO) ?? false)
export const $seekerProByWallet = atom<Record<string, boolean>>(
  loadJson<Record<string, boolean>>(KEY_SEEKER_PRO_MAP, {}),
)
export const $savedExitReceipts = atom<SavedExitReceipt[]>(
  loadJson<SavedExitReceipt[]>(KEY_EXIT_RECEIPTS, []),
)
export const $xrayOwner = atom<string | null>(null)

export function setDemoMode(enabled: boolean) {
  storage.set(KEY_DEMO_MODE, enabled)
  $demoMode.set(enabled)
}

export function setApiBaseUrl(url: string) {
  const normalized = url.trim().replace(/\/+$/, '')
  storage.set(KEY_API_BASE_URL, normalized)
  const resolved = normalized || resolveDefaultApiBaseUrl()
  $apiBaseUrl.set(resolved)
  if (Platform.OS === 'android') {
    try {
      const activeOwner = storage.getString(KEY_ACTIVE_OWNER)?.trim() || 'demo-watchlist'
      const mod = NativeModules.ExitAlarmWidget as
        | { configureBackgroundMonitor?: (u: string, o: string, d: boolean, e: boolean) => void }
        | undefined
      mod?.configureBackgroundMonitor?.(resolved, activeOwner, $demoMode.get(), $alertRules.get().enabled)
    } catch {
      // Non-fatal on unsupported runtimes
    }
  }
}

export function updateAlertRules(patch: Partial<AlertRules>) {
  const next: AlertRules = { ...$alertRules.get(), ...patch }
  storage.set(KEY_ALERT_RULES, JSON.stringify(next))
  $alertRules.set(next)
}

export function toggleMutedMint(mint: string) {
  const current = $alertRules.get()
  const exists = current.mutedMints.includes(mint)
  const mutedMints = exists
    ? current.mutedMints.filter((m) => m !== mint)
    : [...current.mutedMints, mint]
  updateAlertRules({ mutedMints })
}

export function setPriceFloor(mint: string, floorUsd: number | null) {
  const current = $alertRules.get()
  const nextThresholds = { ...(current.priceThresholds ?? {}) }
  if (floorUsd === null || !Number.isFinite(floorUsd) || floorUsd <= 0) {
    delete nextThresholds[mint]
  } else {
    nextThresholds[mint] = floorUsd
  }
  updateAlertRules({ priceThresholds: nextThresholds })
}

export function prependLocalAlert(event: AlertEvent) {
  const next = [event, ...$localAlerts.get()].slice(0, 25)
  storage.set(KEY_LOCAL_ALERTS, JSON.stringify(next))
  $localAlerts.set(next)
}

export function setSeekerProVerified(verified: boolean) {
  storage.set(KEY_SEEKER_PRO, verified)
  $seekerProVerified.set(verified)
}

export function setWalletSeekerPro(walletAddress: string, verified: boolean) {
  const addr = walletAddress.trim()
  if (!addr) return
  const next = { ...$seekerProByWallet.get(), [addr]: verified }
  storage.set(KEY_SEEKER_PRO_MAP, JSON.stringify(next))
  $seekerProByWallet.set(next)
  setSeekerProVerified(verified)
}

export function isWalletSeekerPro(walletAddress: string | null | undefined): boolean {
  if (!walletAddress) return false
  return Boolean($seekerProByWallet.get()[walletAddress.trim()])
}

export function prependExitReceipt(receipt: SavedExitReceipt) {
  const next = [receipt, ...$savedExitReceipts.get()].slice(0, 30)
  storage.set(KEY_EXIT_RECEIPTS, JSON.stringify(next))
  $savedExitReceipts.set(next)
}

export function setXrayOwner(owner: string | null) {
  const trimmed = owner?.trim() || null
  $xrayOwner.set(trimmed)
}

export function rememberActiveOwner(owner: string) {
  storage.set(KEY_ACTIVE_OWNER, owner.trim() || 'demo-watchlist')
}
