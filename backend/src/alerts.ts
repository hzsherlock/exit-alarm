import {
  fetchPoolLiquidityEvents,
  fetchTokenInfo,
  fetchTokensMultiWithPools,
  type OnchainTokenInfo,
} from './coingecko'
import {
  buildTokenRiskMetrics,
  computeRiskAssessment,
  evaluateAlertTriggersWithCooldown,
} from './risk'
import { DEFAULT_UNKNOWN_TRAP_REPORT, inspectMintAccountTraps } from './solana'
import {
  type AlertEvent,
  type AlertRules,
  type DeviceRegistration,
  type Env,
  type LiquidityRemovalSummary,
  type Token2022TrapReport,
  type TokenSnapshot,
} from './types'

const REGISTRY_INDEX_KEY = 'watchers:index'
const DEVICE_KEY_PREFIX = 'device:'
const MEM_ALERTS = new Map<string, AlertEvent[]>()
const MEM_DEVICES = new Map<string, DeviceRegistration>()
const MEM_SNAPSHOTS = new Map<string, Record<string, TokenSnapshot>>()
const MEM_CRON_INFO = new Map<string, { info: OnchainTokenInfo | null; expiresAt: number }>()
const MEM_CRON_TRAPS = new Map<string, { report: Token2022TrapReport; expiresAt: number }>()
let MEM_CRON_CURSOR = 0

async function safeKvGetJson<T>(env: Env, key: string): Promise<T | null> {
  if (!env.ALARM_KV) return null
  try {
    return (await env.ALARM_KV.get(key, 'json')) as T | null
  } catch {
    return null
  }
}

async function safeKvPut(
  env: Env,
  key: string,
  value: string,
  expirationTtl?: number,
): Promise<boolean> {
  if (!env.ALARM_KV) return false
  try {
    await env.ALARM_KV.put(key, value, expirationTtl ? { expirationTtl } : undefined)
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

  await safeKvPut(env, `${DEVICE_KEY_PREFIX}${reg.owner}`, JSON.stringify(reg))
  return reg
}

export async function getDeviceRegistration(
  env: Env,
  owner: string,
): Promise<DeviceRegistration | null> {
  const kv = await safeKvGetJson<DeviceRegistration>(env, `${DEVICE_KEY_PREFIX}${owner}`)
  if (kv) return kv
  return MEM_DEVICES.get(owner) ?? null
}

async function listRegisteredOwners(env: Env): Promise<string[]> {
  const owners = new Set<string>(MEM_DEVICES.keys())

  if (env.ALARM_KV) {
    let listedViaPrefix = false
    if (typeof env.ALARM_KV.list === 'function') {
      try {
        let cursor: string | undefined
        for (let page = 0; page < 5; page += 1) {
          const res = await env.ALARM_KV.list({ prefix: DEVICE_KEY_PREFIX, limit: 100, cursor })
          listedViaPrefix = true
          for (const key of res.keys ?? []) {
            const owner = key.name.slice(DEVICE_KEY_PREFIX.length)
            if (owner) owners.add(owner)
          }
          if (res.list_complete) break
          cursor = res.cursor
          if (!cursor) break
        }
      } catch {
        listedViaPrefix = false
      }
    }

    if (!listedViaPrefix) {
      const legacyOwners = (await safeKvGetJson<string[]>(env, REGISTRY_INDEX_KEY)) ?? []
      for (const owner of legacyOwners) {
        if (owner) owners.add(owner)
      }
    }
  }

  return Array.from(owners)
}

export async function getAlertHistory(env: Env, owner: string): Promise<AlertEvent[]> {
  const kvList = (await safeKvGetJson<AlertEvent[]>(env, `alerts:${owner}`)) ?? []
  const memList = MEM_ALERTS.get(owner) ?? []
  const seen = new Set<string>()
  return [...memList, ...kvList]
    .filter((a) => Boolean(a?.id) && !seen.has(a.id) && Boolean(seen.add(a.id)))
    .sort((a, b) => {
      const msA = Date.parse(a.triggeredAt)
      const msB = Date.parse(b.triggeredAt)
      return (Number.isFinite(msB) ? msB : 0) - (Number.isFinite(msA) ? msA : 0)
    })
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
  const owners = await listRegisteredOwners(env)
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

  // Deduplicated market fetch across all registered wallets
  const marketMap = await fetchTokensMultiWithPools(env, uniqueMints)

  // Round-robin refresh of up to 12 mints per cron run; remaining mints read from KV/memory cache
  const MAX_LIVE_REFRESH = 12
  const refreshTargets = new Set<string>()
  const nowMs = Date.now()
  const infoMap = new Map<string, OnchainTokenInfo | null>()
  const trapMap = new Map<string, Token2022TrapReport>()

  // Load cached info & Token-2022 traps first
  await Promise.all(
    uniqueMints.map(async (mint) => {
      const memInfo = MEM_CRON_INFO.get(mint)
      if (memInfo && nowMs < memInfo.expiresAt) {
        infoMap.set(mint, memInfo.info)
      } else {
        const kvInfo = await safeKvGetJson<OnchainTokenInfo>(env, `cron:info:${mint}`)
        if (kvInfo) {
          MEM_CRON_INFO.set(mint, { info: kvInfo, expiresAt: nowMs + 3_600_000 })
          infoMap.set(mint, kvInfo)
        }
      }

      const memTrap = MEM_CRON_TRAPS.get(mint)
      if (memTrap && nowMs < memTrap.expiresAt) {
        trapMap.set(mint, memTrap.report)
      } else {
        const kvTrap = await safeKvGetJson<Token2022TrapReport>(env, `cron:trap:${mint}`)
        if (kvTrap) {
          MEM_CRON_TRAPS.set(mint, { report: kvTrap, expiresAt: nowMs + 86_400_000 })
          trapMap.set(mint, kvTrap)
        }
      }
    }),
  )

  // Prioritize uncached mints, then fill remaining slots via round-robin cursor
  for (const mint of uniqueMints) {
    if (refreshTargets.size >= MAX_LIVE_REFRESH) break
    if (!infoMap.has(mint) || !trapMap.has(mint)) {
      refreshTargets.add(mint)
    }
  }
  if (refreshTargets.size < Math.min(MAX_LIVE_REFRESH, uniqueMints.length)) {
    for (let i = 0; i < uniqueMints.length && refreshTargets.size < MAX_LIVE_REFRESH; i += 1) {
      const idx = (MEM_CRON_CURSOR + i) % uniqueMints.length
      refreshTargets.add(uniqueMints[idx])
    }
    MEM_CRON_CURSOR = (MEM_CRON_CURSOR + MAX_LIVE_REFRESH) % uniqueMints.length
  }

  await Promise.all(
    Array.from(refreshTargets).map(async (mint) => {
      const [info, trap] = await Promise.all([
        fetchTokenInfo(env, mint).catch(() => null),
        trapMap.has(mint)
          ? Promise.resolve(trapMap.get(mint)!)
          : inspectMintAccountTraps(env, mint).catch(() => ({ ...DEFAULT_UNKNOWN_TRAP_REPORT })),
      ])

      infoMap.set(mint, info)
      MEM_CRON_INFO.set(mint, { info, expiresAt: nowMs + 3_600_000 })
      if (info) {
        await safeKvPut(env, `cron:info:${mint}`, JSON.stringify(info), 3600)
      }

      trapMap.set(mint, trap)
      MEM_CRON_TRAPS.set(mint, { report: trap, expiresAt: nowMs + 86_400_000 })
      if (trap.program !== 'unknown') {
        await safeKvPut(env, `cron:trap:${mint}`, JSON.stringify(trap), 86_400)
      }
    }),
  )

  // Fetch LP removal events for up to 4 pools with thin or active liquidity risk
  const lpEventsMap = new Map<string, LiquidityRemovalSummary>()
  const lpCandidates = uniqueMints
    .filter((mint) => {
      const token = marketMap.get(mint)
      const topPool = token?.topPools[0]
      if (!topPool) return false
      const liq = topPool.reserveUsd ?? token?.totalReserveUsd ?? 0
      const drop1h = topPool.priceChange1hPct ?? 0
      return liq < 100_000 || drop1h <= -10
    })
    .slice(0, 4)

  await Promise.all(
    lpCandidates.map(async (mint) => {
      const token = marketMap.get(mint)
      const topPool = token?.topPools[0]
      if (!topPool) return
      const info = infoMap.get(mint) ?? null
      const ev = await fetchPoolLiquidityEvents(env, topPool.address, {
        dex: topPool.dex,
        developerAddress: info?.developerAddress ?? null,
      }).catch(() => null)
      if (ev) lpEventsMap.set(mint, ev)
    }),
  )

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
    const token2022 = trapMap.get(mint) ?? null
    const liquidityEvents = lpEventsMap.get(mint) ?? null
    const liquidityUsd = topPool?.reserveUsd ?? token.totalReserveUsd

    const risk = computeRiskAssessment(
      buildTokenRiskMetrics({
        liquidityUsd,
        primaryPool: topPool,
        info,
        token2022,
        liquidityEvents,
      }),
    )

    mintTelemetryMap.set(mint, {
      snapshot: {
        mint,
        symbol: token.symbol,
        priceUsd: token.priceUsd,
        liquidityUsd,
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

        const prevSnap = prevSnapshots[mint]
        const { event: alertEvent, nextLastAlertAtByKind } = evaluateAlertTriggersWithCooldown({
          owner,
          previous: prevSnap ?? null,
          current: telemetry.snapshot,
          priceChange1hPct: telemetry.priceChange1hPct,
          rules: reg.rules,
        })

        const currentSnapshot: TokenSnapshot = {
          ...telemetry.snapshot,
          lastAlertAtByKind: nextLastAlertAtByKind,
        }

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
