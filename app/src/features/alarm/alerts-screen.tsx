import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useToast } from 'heroui-native/toast'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, ScrollView, Switch, Text, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { formatError } from '@/features/wallet/util/format-error'
import {
  authenticateWalletWithSiws,
  registerAlertRules,
  triggerServerBackgroundAlert,
} from './api-client'
import { ensureNotificationPermissions, triggerSimulatedRugAlert } from './notifications'
import {
  $alertRules,
  $authTokensByWallet,
  $demoMode,
  $localAlerts,
  $seekerProByWallet,
  getWalletAuthToken,
  toggleMutedMint,
  updateAlertRules,
} from './store'
import { CoinGeckoAttribution } from './ui/coingecko-attribution'
import { useExitAlarmPortfolio } from './wallet-tokens'
import {
  type BackgroundMonitorStatus,
  configureAndroidBackgroundMonitor,
  getAndroidBackgroundMonitorStatus,
  scheduleAndroidBackgroundWakeup,
} from './widget-bridge'

const SENSITIVITY_PRESETS = [
  { label: 'Strict (45+)', maxRiskScore: 45, liquidityDropPct: 25, priceDrop1hPct: 15 },
  { label: 'Balanced (65+)', maxRiskScore: 65, liquidityDropPct: 40, priceDrop1hPct: 25 },
  { label: 'Critical (75+)', maxRiskScore: 75, liquidityDropPct: 50, priceDrop1hPct: 35 },
] as const

export function AlertsScreen() {
  const { account, signIn } = useMobileWallet()
  const router = useRouter()
  const { tintColor } = useTheme()
  const { toast } = useToast()

  const rules = useStore($alertRules)
  const localAlerts = useStore($localAlerts)
  const demoMode = useStore($demoMode)
  const authTokensByWallet = useStore($authTokensByWallet)
  const seekerProMap = useStore($seekerProByWallet)
  const sgtQuery = useHasSeekerGenesisToken(
    account?.address ?? ('11111111111111111111111111111111' as never),
  )
  const isSeekerPro = Boolean(account && (seekerProMap[account.address.toString()] || sgtQuery.data))
  const maxWatchedMints = isSeekerPro ? 30 : 5

  const portfolioQuery = useExitAlarmPortfolio(demoMode)
  const tokens = useMemo(() => portfolioQuery.data?.tokens ?? [], [portfolioQuery.data?.tokens])
  const watchedMintsKey = useMemo(() => tokens.map((t) => t.mint).join(','), [tokens])

  const [syncing, setSyncing] = useState(false)
  const [simulating, setSimulating] = useState(false)
  const [armingBg, setArmingBg] = useState(false)
  const [bgStatus, setBgStatus] = useState<BackgroundMonitorStatus | null>(null)

  useEffect(() => {
    void getAndroidBackgroundMonitorStatus().then((status) => {
      if (status) setBgStatus(status)
    })
  }, [rules.enabled])

  useEffect(() => {
    if (!account || demoMode || tokens.length === 0) return
    const ownerStr = account.address.toString()
    if (!getWalletAuthToken(ownerStr)) return
    const timer = setTimeout(() => {
      void registerAlertRules({
        owner: ownerStr,
        rules: {
          ...rules,
          watchedMints: tokens.map((t) => t.mint),
        },
      }).catch(() => {
        // Silent background auto-sync; user can always trigger manual Sync
      })
    }, 800)
    return () => clearTimeout(timer)
  }, [account, demoMode, rules, tokens, watchedMintsKey, authTokensByWallet])

  async function ensureSessionToken(ownerStr: string): Promise<string> {
    const existing = getWalletAuthToken(ownerStr)
    if (existing) return existing
    const verified = await authenticateWalletWithSiws(ownerStr, signIn)
    return verified.sessionToken ?? ''
  }

  async function handleArmBackgroundTest() {
    if (armingBg) return
    setArmingBg(true)
    try {
      await ensureNotificationPermissions()
      const useDemoOwner = demoMode || !account
      const ownerKey = useDemoOwner ? 'demo-watchlist' : account.address.toString()
      let authToken = ''
      if (!useDemoOwner) {
        authToken = await ensureSessionToken(ownerKey)
      }
      configureAndroidBackgroundMonitor({
        owner: ownerKey,
        demoMode: useDemoOwner,
        enabled: true,
        authToken,
      })
      const topToken = tokens[0]
      await triggerServerBackgroundAlert({
        owner: ownerKey,
        mint: topToken?.mint,
        symbol: topToken?.symbol ?? 'HIGH-RISK',
        riskScore: Math.max(85, topToken?.risk.score ?? 92),
        priceUsd: topToken?.priceUsd ?? 0,
      })
      const scheduled = scheduleAndroidBackgroundWakeup(10)
      const latestStatus = await getAndroidBackgroundMonitorStatus()
      if (latestStatus) setBgStatus(latestStatus)

      toast.show({
        label: scheduled ? 'Background Worker Armed (10s)' : 'Server Alert Queued',
        description: scheduled
          ? 'You can close or lock the app now — native Android WorkManager will wake up in 10s, fetch from Cloudflare Worker, and fire a heads-up alarm.'
          : 'Server alert queued on Cloudflare Worker KV.',
        placement: 'top',
        variant: 'success',
      })
    } catch (error) {
      toast.show({
        label: 'Background test error',
        description: formatError(error),
        placement: 'bottom',
        variant: 'danger',
      })
    } finally {
      setArmingBg(false)
    }
  }

  async function handleSyncToWorker() {
    if (!account) {
      toast.show({
        label: 'Connect wallet first',
        description: 'Connect your wallet to register server-side cron monitoring.',
        placement: 'bottom',
        variant: 'warning',
      })
      return
    }

    setSyncing(true)
    try {
      const ownerStr = account.address.toString()
      const authToken = await ensureSessionToken(ownerStr)
      configureAndroidBackgroundMonitor({
        owner: ownerStr,
        demoMode: false,
        enabled: rules.enabled,
        authToken,
      })
      await registerAlertRules({
        owner: ownerStr,
        rules: {
          ...rules,
          watchedMints: tokens.map((t) => t.mint),
        },
      })
      toast.show({
        label: 'Watchlist synced to Worker',
        description: `Monitoring ${Math.min(tokens.length, maxWatchedMints)}/${maxWatchedMints} token(s) on 5-minute cron intervals.`,
        placement: 'bottom',
        variant: 'success',
      })
    } catch (error) {
      toast.show({
        label: 'Sync failed',
        description: formatError(error),
        placement: 'bottom',
        variant: 'danger',
      })
    } finally {
      setSyncing(false)
    }
  }

  async function handleSimulateAlert() {
    if (simulating) return
    setSimulating(true)
    try {
      const event = await triggerSimulatedRugAlert({
        owner: account?.address.toString() ?? 'demo-watchlist',
        token: tokens[0] ?? null,
      })
      toast.show({
        label: event.title,
        description: 'Local Android notification triggered — tap it to open Exit Flow.',
        placement: 'top',
        variant: 'danger',
      })
    } catch (error) {
      toast.show({
        label: 'Notification error',
        description: formatError(error),
        placement: 'bottom',
        variant: 'danger',
      })
    } finally {
      setSimulating(false)
    }
  }

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="gap-4 px-4 py-3 pb-12"
    >
      {/* Master Alarm Control */}
      <Card className="gap-3 p-4">
        <View className="flex-row items-center justify-between">
          <View className="flex-1 gap-0.5">
            <Text className="text-lg font-bold text-neutral-900 dark:text-white">
              Rug Pull Shield
            </Text>
            <Text className="text-xs text-neutral-500 dark:text-neutral-400">
              Trigger high-priority alarm on liquidity pull or whale dump.
            </Text>
          </View>
          <Switch
            onValueChange={(enabled) => {
              updateAlertRules({ enabled })
              configureAndroidBackgroundMonitor({
                owner: account?.address.toString() ?? 'demo-watchlist',
                demoMode: demoMode || !account,
                enabled,
              })
            }}
            thumbColor={rules.enabled ? '#EF4444' : '#9CA3AF'}
            trackColor={{ false: '#374151', true: '#EF444455' }}
            value={rules.enabled}
          />
        </View>

        <View className="gap-2 pt-1">
          <Text className="text-xs font-bold tracking-wider text-neutral-500 dark:text-neutral-400">
            GLOBAL SENSITIVITY
          </Text>
          <View className="flex-row gap-2">
            {SENSITIVITY_PRESETS.map((preset) => {
              const active = rules.maxRiskScore === preset.maxRiskScore
              return (
                <Button
                  key={preset.label}
                  className="flex-1"
                  onPress={() =>
                    updateAlertRules({
                      maxRiskScore: preset.maxRiskScore,
                      liquidityDropPct: preset.liquidityDropPct,
                      priceDrop1hPct: preset.priceDrop1hPct,
                    })
                  }
                  size="sm"
                  variant={active ? 'primary' : 'outline'}
                >
                  <Button.Label>{preset.label}</Button.Label>
                </Button>
              )
            })}
          </View>
        </View>

        <View className="gap-1 rounded-xl bg-neutral-100 p-3 dark:bg-neutral-900">
          <Text className="text-xs text-neutral-600 dark:text-neutral-300">
            {`Triggers: Liq -${rules.liquidityDropPct}% · 1h Drop -${rules.priceDrop1hPct}% · Risk ≥ ${rules.maxRiskScore}`}
          </Text>
          <Text className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
            {isSeekerPro
              ? `Watched-mint cap: Seeker Pro (up to 30 tokens)`
              : `Watched-mint cap: Standard Shield (up to 5 tokens · Seeker Pro: up to 30)`}
          </Text>
        </View>

        <View className="flex-row gap-2.5">
          <Button
            className="flex-1"
            isDisabled={simulating}
            onPress={() => void handleSimulateAlert()}
            size="sm"
            variant="danger"
          >
            <View className="flex-row items-center gap-1.5">
              <Ionicons color="#FFFFFF" name="notifications" size={16} />
              <Button.Label>Simulate Rug Alert</Button.Label>
            </View>
          </Button>
          <Button
            className="flex-1"
            isDisabled={syncing}
            onPress={() => void handleSyncToWorker()}
            size="sm"
            variant="outline"
          >
            <View className="flex-row items-center gap-1.5">
              <Ionicons color={tintColor} name="cloud-upload-outline" size={16} />
              <Button.Label>{syncing ? 'Syncing...' : 'Sync to Worker'}</Button.Label>
            </View>
          </Button>
        </View>
      </Card>

      {/* Native Android WorkManager Background Monitor */}
      <Card className="gap-2.5 p-4">
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#22C55E" name="hardware-chip-outline" size={18} />
            <Text className="text-xs font-bold tracking-wider text-neutral-500 dark:text-neutral-400">
              BACKGROUND SHIELD (ANDROID WORKMANAGER)
            </Text>
          </View>
          <Text className="text-[11px] font-bold text-green-500">
            {rules.enabled ? 'ACTIVE' : 'PAUSED'}
          </Text>
        </View>
        <Text className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
          Native Kotlin WorkManager polls our Cloudflare Worker even when Exit Alarm is closed or locked, refreshing both the 4x2 Shield & 2x2 Panic Pulse home widgets and firing cold-start dual-action heads-up rug alarms (Panic Exit / Inspect Risk).
        </Text>
        {bgStatus?.lastCheckAt ? (
          <Text className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
            {`Last OS wakeup: ${bgStatus.lastCheckAt} (${bgStatus.lastCheckStatus})`}
          </Text>
        ) : null}
        <Button
          isDisabled={armingBg}
          onPress={() => void handleArmBackgroundTest()}
          size="sm"
          variant="outline"
        >
          <View className="flex-row items-center gap-1.5">
            <Ionicons color={tintColor} name="timer-outline" size={16} />
            <Button.Label>
              {armingBg ? 'Arming Worker...' : 'Test Background Wakeup (10s, Works Closed)'}
            </Button.Label>
          </View>
        </Button>
      </Card>

      {/* Per-Token Toggles */}
      {tokens.length > 0 ? (
        <Card className="gap-3 p-4">
          <Text className="text-xs font-bold tracking-wider text-neutral-500 dark:text-neutral-400">
            PER-TOKEN WATCH TOGGLES
          </Text>
          {tokens.map((token) => {
            const watched = !rules.mutedMints.includes(token.mint)
            return (
              <View
                key={token.mint}
                className="flex-row items-center justify-between border-t border-neutral-200/70 pt-2.5 dark:border-neutral-800"
              >
                <View className="flex-1">
                  <Text className="text-sm font-bold text-neutral-900 dark:text-white">
                    {token.symbol}
                  </Text>
                  <Text className="text-xs text-neutral-500 dark:text-neutral-400">
                    {`Risk ${token.risk.score}/100 (${token.risk.level})`}
                  </Text>
                </View>
                <Switch
                  onValueChange={() => toggleMutedMint(token.mint)}
                  value={watched}
                />
              </View>
            )
          })}
        </Card>
      ) : null}

      {/* Alert History */}
      <Card className="gap-3 p-4">
        <Text className="text-xs font-bold tracking-wider text-neutral-500 dark:text-neutral-400">
          RECENT RUG ALARMS
        </Text>
        {localAlerts.length === 0 ? (
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            {'No alarms triggered yet. Tap "Simulate Rug Alert" above to test the full notification → one-tap Exit Flow.'}
          </Text>
        ) : (
          localAlerts.map((alert) => (
            <Pressable
              key={alert.id}
              onPress={() =>
                router.push({
                  pathname: '/exit/[mint]',
                  params: {
                    mint: alert.mint,
                    symbol: alert.symbol,
                    priceUsd: String(alert.priceUsd),
                    riskScore: String(alert.riskScore),
                    programType: demoMode ? 'demo-watchlist' : undefined,
                  },
                })
              }
            >
              <View className="gap-1 rounded-xl border border-red-500/30 bg-red-500/5 p-3">
                <View className="flex-row items-center justify-between">
                  <Text className="text-sm font-bold text-red-500">{alert.title}</Text>
                  <Ionicons color="#EF4444" name="arrow-forward-circle" size={18} />
                </View>
                <Text className="text-xs text-neutral-700 dark:text-neutral-300">
                  {alert.reason}
                </Text>
                <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  {`${new Date(alert.triggeredAt).toLocaleTimeString()} · Tap to Exit to USDC`}
                </Text>
              </View>
            </Pressable>
          ))
        )}
      </Card>

      <CoinGeckoAttribution />
    </ScrollView>
  )
}
