import { atom } from 'nanostores'
import { createMMKV } from 'react-native-mmkv'
import type { AlertEvent, AlertRules } from './types'

const storage = createMMKV({ id: 'exit-alarm-prefs' })

const KEY_DEMO_MODE = 'alarm:demoMode'
const KEY_API_BASE_URL = 'alarm:apiBaseUrl'
const KEY_ALERT_RULES = 'alarm:alertRules'
const KEY_LOCAL_ALERTS = 'alarm:localAlerts'
const KEY_SEEKER_PRO = 'alarm:seekerProVerified'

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

export function setDemoMode(enabled: boolean) {
  storage.set(KEY_DEMO_MODE, enabled)
  $demoMode.set(enabled)
}

export function setApiBaseUrl(url: string) {
  const normalized = url.trim().replace(/\/+$/, '')
  storage.set(KEY_API_BASE_URL, normalized)
  $apiBaseUrl.set(normalized || resolveDefaultApiBaseUrl())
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
