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
  if (!env.ALARM_KV) return reg

  await env.ALARM_KV.put(`device:${reg.owner}`, JSON.stringify(reg))

  const indexRaw = ((await env.ALARM_KV.get(REGISTRY_INDEX_KEY, 'json')) as string[] | null) ?? []
  if (!indexRaw.includes(reg.owner)) {
    indexRaw.push(reg.owner)
    await env.ALARM_KV.put(REGISTRY_INDEX_KEY, JSON.stringify(indexRaw))
  }

  return reg
}

export async function getDeviceRegistration(
  env: Env,
  owner: string,
): Promise<DeviceRegistration | null> {
  if (!env.ALARM_KV) return null
  return (await env.ALARM_KV.get(`device:${owner}`, 'json')) as DeviceRegistration | null
}

export async function getAlertHistory(env: Env, owner: string): Promise<AlertEvent[]> {
  if (!env.ALARM_KV) return []
  return ((await env.ALARM_KV.get(`alerts:${owner}`, 'json')) as AlertEvent[] | null) ?? []
}

async function appendAlertEvent(env: Env, owner: string, event: AlertEvent): Promise<void> {
  if (!env.ALARM_KV) return
  const existing = await getAlertHistory(env, owner)
  const next = [event, ...existing].slice(0, 30)
  await env.ALARM_KV.put(`alerts:${owner}`, JSON.stringify(next))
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

export async function runScheduledMonitor(env: Env): Promise<{
  checkedOwners: number
  checkedMints: number
  triggeredAlerts: number
}> {
  if (!env.ALARM_KV) {
    return { checkedOwners: 0, checkedMints: 0, triggeredAlerts: 0 }
  }

  const owners = ((await env.ALARM_KV.get(REGISTRY_INDEX_KEY, 'json')) as string[] | null) ?? []
  let checkedMints = 0
  let triggeredAlerts = 0

  for (const owner of owners) {
    const reg = await getDeviceRegistration(env, owner)
    if (!reg || !reg.rules.enabled) continue

    const mints = (reg.rules.watchedMints ?? []).filter(Boolean)
    if (mints.length === 0) continue

    const marketMap = await fetchTokensMultiWithPools(env, mints)
    const prevSnapshots =
      ((await env.ALARM_KV.get(`snapshots:${owner}`, 'json')) as Record<string, TokenSnapshot> | null) ??
      {}
    const nextSnapshots: Record<string, TokenSnapshot> = { ...prevSnapshots }

    for (const mint of mints) {
      const token = marketMap.get(mint)
      if (!token) continue
      checkedMints += 1

      const topPool = token.topPools[0] ?? null
      const info = await fetchTokenInfo(env, mint).catch(() => null)
      const sellBuyRatio1h =
        topPool && topPool.buys1h > 0
          ? topPool.sells1h / topPool.buys1h
          : topPool && topPool.sells1h > 0
            ? topPool.sells1h
            : null

      const risk = computeRiskAssessment({
        mintAuthorityActive: info ? info.mintAuthority === 'yes' : null,
        freezeAuthorityActive: info ? info.freezeAuthority === 'yes' : null,
        top10HolderPct: info?.top10Pct ?? null,
        liquidityUsd: topPool?.reserveUsd ?? token.totalReserveUsd,
        poolAgeHours: topPool?.poolAgeHours ?? null,
        sellBuyRatio1h,
        priceChange1hPct: topPool?.priceChange1hPct ?? null,
        gtScore: info?.gtScore ?? null,
        gtVerified: info ? info.gtVerified : null,
        isHoneypot: info?.isHoneypot ?? null,
        developerHoldingPct: info?.developerHoldingPct ?? null,
      })

      const currentSnapshot: TokenSnapshot = {
        mint,
        symbol: token.symbol,
        priceUsd: token.priceUsd,
        liquidityUsd: topPool?.reserveUsd ?? token.totalReserveUsd,
        top10HolderPct: info?.top10Pct ?? null,
        riskScore: risk.score,
        capturedAt: new Date().toISOString(),
      }

      const alertEvent = evaluateAlertTriggers({
        owner,
        previous: prevSnapshots[mint] ?? null,
        current: currentSnapshot,
        priceChange1hPct: topPool?.priceChange1hPct ?? null,
        rules: reg.rules,
      })

      nextSnapshots[mint] = currentSnapshot

      if (alertEvent) {
        triggeredAlerts += 1
        await appendAlertEvent(env, owner, alertEvent)
        if (reg.expoPushToken) {
          await sendExpoPushNotification(reg.expoPushToken, alertEvent).catch(() => undefined)
        }
      }
    }

    await env.ALARM_KV.put(`snapshots:${owner}`, JSON.stringify(nextSnapshots))
  }

  return { checkedOwners: owners.length, checkedMints, triggeredAlerts }
}
