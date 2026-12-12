import { fetchTokenInfo, fetchTokensMultiWithPools } from './coingecko'
import { computeRiskAssessment, evaluateAlertTriggers } from './risk'
import {
  type AlertEvent,
  type AlertRules,
  type DeviceRegistration,
  type Env,
  type TokenSnapshot,
} from './types'

const REGISTRY_INDEX_KEY = 'watchers:index'
const MEM_ALERTS = new Map<string, AlertEvent[]>()
const MEM_DEVICES = new Map<string, DeviceRegistration>()
const MEM_SNAPSHOTS = new Map<string, Record<string, TokenSnapshot>>()

async function safeKvGetJson<T>(env: Env, key: string): Promise<T | null> {
  if (!env.ALARM_KV) return null
  try {
    return (await env.ALARM_KV.get(key, 'json')) as T | null
  } catch {
    return null
  }
}

async function safeKvPut(env: Env, key: string, value: string): Promise<boolean> {
  if (!env.ALARM_KV) return false
  try {
    await env.ALARM_KV.put(key, value)
    return true
  } catch {
    return false
  }
}

export const DEFAULT_ALERT_RULES: AlertRules = {
  enabled: true,
  maxRiskScore: 65,
  liquidityDropPct: 40,
  priceDrop1hPct: 25,
  topHolderDropPct: 5,
}

export async function saveDeviceRegistration(
  env: Env,
  reg: DeviceRegistration,
): Promise<DeviceRegistration> {
  MEM_DEVICES.set(reg.owner, reg)
  if (!env.ALARM_KV) return reg

  await safeKvPut(env, `device:${reg.owner}`, JSON.stringify(reg))

  const indexRaw = (await safeKvGetJson<string[]>(env, REGISTRY_INDEX_KEY)) ?? []
  if (!indexRaw.includes(reg.owner)) {
    indexRaw.push(reg.owner)
    await safeKvPut(env, REGISTRY_INDEX_KEY, JSON.stringify(indexRaw))
  }

  return reg
}

export async function getDeviceRegistration(
  env: Env,
  owner: string,
): Promise<DeviceRegistration | null> {
  const kv = await safeKvGetJson<DeviceRegistration>(env, `device:${owner}`)
  if (kv) return kv
  return MEM_DEVICES.get(owner) ?? null
}

export async function getAlertHistory(env: Env, owner: string): Promise<AlertEvent[]> {
  const kvList = (await safeKvGetJson<AlertEvent[]>(env, `alerts:${owner}`)) ?? []
  const memList = MEM_ALERTS.get(owner) ?? []
  const seen = new Set<string>()
  return [...memList, ...kvList]
    .filter((a) => Boolean(a?.id) && !seen.has(a.id) && Boolean(seen.add(a.id)))
    .slice(0, 30)
}

export async function appendAlertEvent(env: Env, owner: string, event: AlertEvent): Promise<void> {
  const prevMem = MEM_ALERTS.get(owner) ?? []
  MEM_ALERTS.set(owner, [event, ...prevMem].slice(0, 30))
  if (!env.ALARM_KV) return
  const existing = await getAlertHistory(env, owner)
  const next = [event, ...existing.filter((e) => e.id !== event.id)].slice(0, 30)
  await safeKvPut(env, `alerts:${owner}`, JSON.stringify(next))
}

export async function sendExpoPushNotification(
  expoPushToken: string,
  event: AlertEvent,
): Promise<{ sent: boolean; status?: number }> {
  if (!expoPushToken.startsWith('ExponentPushToken[') && !expoPushToken.startsWith('ExpoPushToken[')) {
    return { sent: false }
  }

  const res = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Accept-encoding': 'gzip, deflate',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      to: expoPushToken,
      sound: 'default',
      priority: 'high',
      title: event.title,
      body: event.body,
      data: {
        mint: event.mint,
        symbol: event.symbol,
        riskScore: event.riskScore,
        action: 'open-exit',
      },
    }),
  })

  return { sent: res.ok, status: res.status }
}

function hasMaterialSnapshotChange(
  prev: TokenSnapshot | undefined,
  curr: TokenSnapshot,
): boolean {
  if (!prev) return true
  const capturedMs = Date.parse(prev.capturedAt)
  if (!Number.isFinite(capturedMs) || Date.now() - capturedMs >= 30 * 60_000) {
    return true
  }
  if (Math.abs(curr.riskScore - prev.riskScore) >= 10) {
    return true
  }
  if (prev.liquidityUsd > 0 && Math.abs(curr.liquidityUsd - prev.liquidityUsd) / prev.liquidityUsd >= 0.1) {
    return true
  }
  if (prev.priceUsd > 0 && Math.abs(curr.priceUsd - prev.priceUsd) / prev.priceUsd >= 0.1) {
    return true
  }
  return false
}

export async function runScheduledMonitor(env: Env): Promise<{
  checkedOwners: number
  checkedMints: number
  triggeredAlerts: number
}> {
  const kvOwners = (await safeKvGetJson<string[]>(env, REGISTRY_INDEX_KEY)) ?? []
  const owners = Array.from(new Set([...kvOwners, ...MEM_DEVICES.keys()]))
  let checkedMints = 0
  let triggeredAlerts = 0

  const activeRegs: Array<{ reg: DeviceRegistration; mints: string[] }> = []
  const allMintsSet = new Set<string>()

  for (const owner of owners) {
    try {
      const reg = await getDeviceRegistration(env, owner)
      if (!reg || !reg.rules.enabled) continue

      const mints = Array.from(new Set((reg.rules.watchedMints ?? []).filter(Boolean)))
      if (mints.length === 0) continue

      activeRegs.push({ reg, mints })
      for (const mint of mints) {
        allMintsSet.add(mint)
      }
    } catch (err) {
      console.error(JSON.stringify({ event: 'cron_reg_load_error', owner, error: String(err) }))
    }
  }

  const uniqueMints = Array.from(allMintsSet)
  if (uniqueMints.length === 0) {
    return { checkedOwners: owners.length, checkedMints: 0, triggeredAlerts: 0 }
  }

  // Deduplicated fetch across all registered wallets (<15 external subrequests)
  const marketMap = await fetchTokensMultiWithPools(env, uniqueMints)
  const infoEntries = await Promise.all(
    uniqueMints.slice(0, 12).map(async (mint) => {
      const info = await fetchTokenInfo(env, mint).catch(() => null)
      return [mint, info] as const
    }),
  )
  const infoMap = new Map(infoEntries)

  const mintTelemetryMap = new Map<
    string,
    { snapshot: TokenSnapshot; priceChange1hPct: number | null }
  >()
  const capturedAt = new Date().toISOString()

  for (const mint of uniqueMints) {
    const token = marketMap.get(mint)
    if (!token) continue

    const topPool = token.topPools[0] ?? null
    const info = infoMap.get(mint) ?? null
    const sellBuyRatio1h =
      topPool && topPool.buys1h > 0 ? topPool.sells1h / topPool.buys1h : null

    const risk = computeRiskAssessment({
      mintAuthorityActive: info ? info.mintAuthority === 'yes' : null,
      freezeAuthorityActive: info ? info.freezeAuthority === 'yes' : null,
      top10HolderPct: info?.top10Pct ?? null,
      liquidityUsd: topPool?.reserveUsd ?? token.totalReserveUsd,
      poolAgeHours: topPool?.poolAgeHours ?? null,
      sellBuyRatio1h,
      buys1h: topPool?.buys1h ?? null,
      sells1h: topPool?.sells1h ?? null,
      priceChange1hPct: topPool?.priceChange1hPct ?? null,
      gtScore: info?.gtScore ?? null,
      gtVerified: info ? info.gtVerified : null,
      isHoneypot: info?.isHoneypot ?? null,
      developerHoldingPct: info?.developerHoldingPct ?? null,
    })

    mintTelemetryMap.set(mint, {
      snapshot: {
        mint,
        symbol: token.symbol,
        priceUsd: token.priceUsd,
        liquidityUsd: topPool?.reserveUsd ?? token.totalReserveUsd,
        top10HolderPct: info?.top10Pct ?? null,
        riskScore: risk.score,
        capturedAt,
      },
      priceChange1hPct: topPool?.priceChange1hPct ?? null,
    })
  }

  for (const { reg, mints } of activeRegs) {
    const owner = reg.owner
    try {
      const prevSnapshots =
        (await safeKvGetJson<Record<string, TokenSnapshot>>(env, `snapshots:${owner}`)) ??
        MEM_SNAPSHOTS.get(owner) ??
        {}
      const nextSnapshots: Record<string, TokenSnapshot> = { ...prevSnapshots }
      let ownerTriggered = 0
      let shouldPersistSnapshots = false

      for (const mint of mints) {
        const telemetry = mintTelemetryMap.get(mint)
        if (!telemetry) continue
        checkedMints += 1

        const currentSnapshot = telemetry.snapshot
        const prevSnap = prevSnapshots[mint]
        const alertEvent = evaluateAlertTriggers({
          owner,
          previous: prevSnap ?? null,
          current: currentSnapshot,
          priceChange1hPct: telemetry.priceChange1hPct,
          rules: reg.rules,
        })

        if (hasMaterialSnapshotChange(prevSnap, currentSnapshot)) {
          shouldPersistSnapshots = true
        }
        nextSnapshots[mint] = currentSnapshot

        if (alertEvent) {
          ownerTriggered += 1
          triggeredAlerts += 1
          shouldPersistSnapshots = true
          await appendAlertEvent(env, owner, alertEvent)
          if (reg.expoPushToken) {
            await sendExpoPushNotification(reg.expoPushToken, alertEvent).catch(() => undefined)
          }
        }
      }

      MEM_SNAPSHOTS.set(owner, nextSnapshots)
      if (shouldPersistSnapshots || ownerTriggered > 0) {
        await safeKvPut(env, `snapshots:${owner}`, JSON.stringify(nextSnapshots))
      }
    } catch (err) {
      console.error(JSON.stringify({ event: 'cron_owner_error', owner, error: String(err) }))
    }
  }

  return { checkedOwners: owners.length, checkedMints, triggeredAlerts }
}
