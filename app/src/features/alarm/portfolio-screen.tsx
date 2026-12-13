import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Chip } from 'heroui-native/chip'
import { useToast } from 'heroui-native/toast'
import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  AppState,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'
import {
  extractSolanaMintFromText,
  isValidSolanaAddressClient,
  registerAlertRules,
} from './api-client'
import { triggerSimulatedRugAlert } from './notifications'
import {
  $alertRules,
  $authTokensByWallet,
  $demoMode,
  $seekerProByWallet,
  $xrayOwner,
  getWalletAuthToken,
  setDemoMode,
  setXrayOwner,
} from './store'
import { CoinGeckoAttribution } from './ui/coingecko-attribution'
import { asciiUpper, formatUsdCompact } from './ui/format'
import { RiskGauge } from './ui/risk-gauge'
import { TokenRowCard } from './ui/token-row-card'
import { useSkrBalance } from './use-skr-balance'
import { useExitAlarmPortfolio } from './wallet-tokens'
import {
  configureAndroidBackgroundMonitor,
  getAndroidClipboardText,
  syncAndroidHomeWidget,
} from './widget-bridge'

const XRAY_PRESETS = [
  {
    label: 'Jupiter DAO / Active',
    address: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
  },
  {
    label: 'Solana DeFi / Whale Active',
    address: 'AVzP2GeRmqGphJsMxWoqjpUifPpCret7LqWhD8NWQK49',
  },
] as const

export function ExitAlarmPortfolioScreen() {
  const wallet = useMobileWallet()
  const { account, chain, connect, disconnect } = wallet
  const router = useRouter()
  const { tintColor } = useTheme()
  const { toast } = useToast()

  const demoMode = useStore($demoMode)
  const alertRules = useStore($alertRules)
  const authTokensByWallet = useStore($authTokensByWallet)
  const seekerProMap = useStore($seekerProByWallet)
  const xrayOwner = useStore($xrayOwner)
  const [simulating, setSimulating] = useState(false)
  const [dismissedClipboardMint, setDismissedClipboardMint] = useState<string | null>(null)
  const [xrayExpanded, setXrayExpanded] = useState(false)
  const [xrayInput, setXrayInput] = useState('')

  const lastVibratedMintRef = useRef<string | null>(null)
  const lastSyncedSigRef = useRef<string | null>(null)

  const portfolioQuery = useExitAlarmPortfolio(demoMode)
  const portfolio = portfolioQuery.data

  const skrDomainQuery = useGetPrimarySkrDomain(
    account?.address ?? ('11111111111111111111111111111111' as never),
  )
  const sgtQuery = useHasSeekerGenesisToken(
    account?.address ?? ('11111111111111111111111111111111' as never),
  )
  const skrBalanceQuery = useSkrBalance(account?.address)

  const skrDomain = account ? skrDomainQuery.data : null
  const isSeekerPro = Boolean(account && (seekerProMap[account.address.toString()] || sgtQuery.data))
  const skrBalance = skrBalanceQuery.data ?? 0

  const tokens = portfolio?.tokens ?? []
  const criticalTokens = tokens.filter((t) => t.risk.score >= 70)
  const highRiskTokens = tokens.filter((t) => t.risk.score >= 45)
  const targetPanicTokens = criticalTokens.length > 0 ? criticalTokens : highRiskTokens
  const estRescueUsd = targetPanicTokens.reduce(
    (sum, t) => sum + (t.exitReality?.estRealizableUsd ?? t.usdValue),
    0,
  )

  const highestRiskScore = portfolio?.highestRiskScore ?? 0
  const riskiestToken = tokens[0] ?? null
  const highestRiskLevel = riskiestToken?.risk.level ?? 'LOW'

  const clipboardQuery = useQuery({
    queryKey: ['exit-alarm-clipboard-mint'],
    staleTime: 10_000,
    queryFn: async () => {
      const raw = await getAndroidClipboardText()
      const detected = extractSolanaMintFromText(raw)
      return detected && isValidSolanaAddressClient(detected) ? detected : null
    },
  })
  const clipboardMint = clipboardQuery.data ?? null

  useEffect(() => {
    let focusTimer: ReturnType<typeof setTimeout> | null = null
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        if (focusTimer) clearTimeout(focusTimer)
        focusTimer = setTimeout(() => {
          void clipboardQuery.refetch()
        }, 350)
      }
    })
    return () => {
      if (focusTimer) clearTimeout(focusTimer)
      sub.remove()
    }
  }, [clipboardQuery])

  useEffect(() => {
    if (
      highestRiskScore >= 70 &&
      riskiestToken?.mint &&
      lastVibratedMintRef.current !== riskiestToken.mint
    ) {
      lastVibratedMintRef.current = riskiestToken.mint
      Vibration.vibrate([0, 80, 60, 120])
    }
  }, [highestRiskScore, riskiestToken?.mint])

  useEffect(() => {
    if (!account || demoMode || xrayOwner || !portfolio?.tokens.length) return
    const ownerStr = account.address.toString()
    if (!getWalletAuthToken(ownerStr)) return
    const mints = portfolio.tokens.map((t) => t.mint).sort()
    const sig = `${ownerStr}:${mints.join(',')}`
    if (lastSyncedSigRef.current === sig) return
    lastSyncedSigRef.current = sig
    void registerAlertRules({
      owner: ownerStr,
      rules: { ...alertRules, watchedMints: mints },
    }).catch(() => {
      // Silent background sync
    })
  }, [account, demoMode, xrayOwner, portfolio?.tokens, alertRules, authTokensByWallet])

  useEffect(() => {
    syncAndroidHomeWidget(portfolio)
  }, [portfolio])

  useEffect(() => {
    const ownerStr = account?.address.toString() ?? 'demo-watchlist'
    configureAndroidBackgroundMonitor({
      owner: ownerStr,
      demoMode: demoMode || !account,
      enabled: alertRules.enabled,
      authToken: ownerStr === 'demo-watchlist' ? '' : (authTokensByWallet[ownerStr] ?? ''),
    })
  }, [account, demoMode, alertRules.enabled, authTokensByWallet])

  async function handlePasteAndScan() {
    const raw = await getAndroidClipboardText()
    const detected = extractSolanaMintFromText(raw)
    void clipboardQuery.refetch()
    if (detected && isValidSolanaAddressClient(detected)) {
      router.push({ pathname: '/token/[mint]', params: { mint: detected } })
      return
    }
    toast.show({
      label: 'No Solana mint found in clipboard',
      description: 'Copy any Solana token mint address or DexScreener/Solscan link first.',
      placement: 'top',
      variant: 'warning',
    })
  }

  function handleInspectXray(addrRaw: string) {
    const trimmed = addrRaw.trim()
    if (!isValidSolanaAddressClient(trimmed)) {
      toast.show({
        label: 'Invalid Solana address',
        description: 'Enter a valid base58 Solana wallet public key.',
        placement: 'top',
        variant: 'danger',
      })
      return
    }
    setXrayInput(trimmed)
    setXrayOwner(trimmed)
    setXrayExpanded(false)
  }

  async function handleSimulateAlert() {
    if (simulating) return
    setSimulating(true)
    try {
      const event = await triggerSimulatedRugAlert({
        owner: account?.address.toString() ?? 'demo-watchlist',
        token: riskiestToken,
      })
      toast.show({
        label: event.title,
        description: 'Notification fired. Tap it or open Exit Flow now.',
        placement: 'top',
        variant: 'danger',
      })
    } catch (error) {
      toast.show({
        label: 'Alert simulation error',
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
      contentContainerClassName="gap-4 px-4 py-3 pb-10"
      refreshControl={
        <RefreshControl
          onRefresh={() => void portfolioQuery.refetch()}
          refreshing={portfolioQuery.isRefetching}
          tintColor={tintColor}
        />
      }
    >
      {/* Read-Only X-Ray Mode Active Banner */}
      {xrayOwner ? (
        <Card className="gap-2 border border-amber-500/50 bg-amber-500/10 p-3.5">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-1 flex-row items-center gap-2">
              <Ionicons color="#F59E0B" name="eye-outline" size={18} />
              <Text className="text-sm font-bold text-amber-600 dark:text-amber-400">
                Read-Only X-Ray Mode
              </Text>
            </View>
            <Button
              onPress={() => {
                setXrayOwner(null)
                setXrayInput('')
              }}
              size="sm"
              variant="outline"
            >
              <Button.Label>Exit X-Ray</Button.Label>
            </Button>
          </View>
          <Text className="text-xs leading-relaxed text-amber-800 dark:text-amber-200">
            {`Inspecting ${ellipsify(xrayOwner, 6)} — live Mainnet swaps are locked while viewing an external wallet.`}
          </Text>
        </Card>
      ) : null}

      {/* Share-Sheet / Clipboard Instant Threat Detector Banner */}
      {clipboardMint && clipboardMint !== dismissedClipboardMint ? (
        <Card className="gap-2 border border-blue-500/40 bg-blue-500/10 p-3.5">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-1 flex-row items-center gap-2">
              <Ionicons color="#3B82F6" name="clipboard-outline" size={18} />
              <View className="flex-1">
                <Text className="text-xs font-bold text-blue-600 dark:text-blue-400">
                  Copied Solana Token Detected
                </Text>
                <Text className="text-[11px] text-neutral-600 dark:text-neutral-300" numberOfLines={1}>
                  {`Scan ${ellipsify(clipboardMint, 6)} in 1 tap`}
                </Text>
              </View>
            </View>
            <View className="flex-row items-center gap-1.5">
              <Button
                onPress={() =>
                  router.push({ pathname: '/token/[mint]', params: { mint: clipboardMint } })
                }
                size="sm"
                variant="primary"
              >
                <Button.Label>Scan Risk</Button.Label>
              </Button>
              <Pressable
                accessibilityLabel="Dismiss clipboard token"
                accessibilityRole="button"
                className="p-1"
                onPress={() => setDismissedClipboardMint(clipboardMint)}
              >
                <Ionicons color="#9CA3AF" name="close" size={18} />
              </Pressable>
            </View>
          </View>
        </Card>
      ) : null}

      {/* Wallet & Seeker Identity Card */}
      {account ? (
        <Card className="gap-2.5 p-4">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-1 flex-row items-center gap-2">
              <Ionicons color={tintColor} name="shield-outline" size={20} />
              <Text className="text-base font-bold text-neutral-900 dark:text-white" numberOfLines={1}>
                {skrDomain ? skrDomain : account.label ?? 'Connected Wallet'}
              </Text>
            </View>
            <View className="flex-row items-center gap-2">
              <View className="rounded-md bg-neutral-200 px-2 py-0.5 dark:bg-neutral-800">
                <Text className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">
                  {asciiUpper(chain.replace('solana:', ''))}
                </Text>
              </View>
              <Pressable
                accessibilityLabel="Disconnect wallet"
                accessibilityRole="button"
                onPress={() => void disconnect()}
              >
                <Ionicons color="#EF4444" name="power" size={18} />
              </Pressable>
            </View>
          </View>
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            {ellipsify(account.address, 6)}
          </Text>
          <View className="flex-row flex-wrap items-center gap-2">
            {isSeekerPro ? (
              <Chip color="success" size="sm" variant="soft">
                Seeker Pro (SGT Verified)
              </Chip>
            ) : (
              <Chip color="default" size="sm" variant="soft">
                Standard Shield
              </Chip>
            )}
            <Chip color="default" size="sm" variant="soft">
              {`SKR: ${skrBalance.toLocaleString('en-US', { maximumFractionDigits: 2 })}`}
            </Chip>
            {demoMode ? (
              <Chip color="warning" size="sm" variant="soft">
                Demo Watchlist (Live CoinGecko)
              </Chip>
            ) : null}
          </View>
        </Card>
      ) : (
        <Card className="gap-3 p-5">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#EF4444" name="warning-outline" size={24} />
            <Card.Title className="flex-1 text-xl font-bold">Exit Alarm</Card.Title>
          </View>
          <Card.Description className="leading-relaxed">
            Wallet-aware rug alarm for Solana holders. Connect via Mobile Wallet Adapter to auto-watch every SPL token and exit to USDC in one tap.
          </Card.Description>
          <WalletUiConnectButton connect={connect} size="lg">
            Connect Mobile Wallet (MWA)
          </WalletUiConnectButton>
          <Button
            onPress={() => setDemoMode(!demoMode)}
            variant="outline"
          >
            <Button.Label>
              {demoMode ? 'Viewing Live Demo Watchlist' : 'Load Demo Watchlist (Live Data)'}
            </Button.Label>
          </Button>
        </Card>
      )}

      {/* Portfolio Risk & Value Summary Hero */}
      <Card className="flex-row items-center justify-between gap-4 p-4">
        <View className="flex-1 gap-1.5">
          <View className="flex-row items-center gap-1.5">
            <View className="h-2 w-2 rounded-full bg-green-500" />
            <Text className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
              WATCHED PORTFOLIO
            </Text>
          </View>
          <Text className="text-3xl font-extrabold text-neutral-900 dark:text-white">
            {portfolio ? formatUsdCompact(portfolio.totalUsdValue) : '—'}
          </Text>
          {portfolio ? (
            <Text className="text-xs font-bold text-green-600 dark:text-green-400">
              {`Realizable Exit: ~${formatUsdCompact(portfolio.totalRealizableUsd ?? portfolio.totalUsdValue)}`}
            </Text>
          ) : null}
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            {portfolio
              ? `${portfolio.solBalance.toFixed(2)} SOL · ${portfolio.tokens.length} SPL monitored`
              : 'Scanning live balances...'}
          </Text>
          <Text className="text-xs font-medium text-neutral-600 dark:text-neutral-300" numberOfLines={1}>
            {riskiestToken ? `Top threat: ${riskiestToken.symbol} (${riskiestToken.risk.score}/100)` : 'All holdings clear'}
          </Text>
        </View>
        <RiskGauge level={highestRiskLevel} score={highestRiskScore} size={86} />
      </Card>

      {/* PANIC EXIT ALL CRITICAL High-Contrast Action Card */}
      {!portfolioQuery.isLoading && targetPanicTokens.length > 0 ? (
        <Card className="gap-2.5 border border-red-500/50 bg-red-500/10 p-4">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-1 flex-row items-center gap-2">
              <Ionicons color="#EF4444" name="warning" size={20} />
              <Text className="flex-1 text-sm font-extrabold text-red-600 dark:text-red-400">
                {criticalTokens.length > 0
                  ? `PANIC EXIT ALL CRITICAL (${criticalTokens.length} BAGS → USDC)`
                  : `PANIC EXIT HIGH-RISK (${highRiskTokens.length} BAGS → USDC)`}
              </Text>
            </View>
          </View>
          <Text className="text-xs leading-relaxed text-neutral-700 dark:text-neutral-200">
            {`~${formatUsdCompact(estRescueUsd)} est. realizable USDC across ${targetPanicTokens.length} risky bag(s) · TxGuard verified evacuation.`}
          </Text>
          <Button onPress={() => router.push('/panic-exit')} size="md" variant="danger">
            <View className="flex-row items-center gap-2">
              <Ionicons color="#FFFFFF" name="flash" size={16} />
              <Button.Label>
                {criticalTokens.length > 0
                  ? `Evacuate ${criticalTokens.length} Critical Bag(s) → USDC`
                  : `Evacuate ${highRiskTokens.length} High-Risk Bag(s) → USDC`}
              </Button.Label>
            </View>
          </Button>
        </Card>
      ) : null}

      {/* Judge Mode & Quick Action Controls */}
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          onPress={() => setDemoMode(!demoMode)}
          size="sm"
          variant={demoMode ? 'primary' : 'outline'}
        >
          <View className="flex-row items-center gap-1">
            <Ionicons color={demoMode ? '#FFFFFF' : tintColor} name="pulse-outline" size={15} />
            <Button.Label>{demoMode ? 'My Wallet' : 'Demo List'}</Button.Label>
          </View>
        </Button>

        <Button
          className="flex-1"
          onPress={() => router.push('/radar')}
          size="sm"
          variant="outline"
        >
          <View className="flex-row items-center gap-1">
            <Ionicons color={tintColor} name="radio-outline" size={15} />
            <Button.Label>Radar</Button.Label>
          </View>
        </Button>

        <Button
          className="flex-1"
          isDisabled={simulating}
          onPress={() => void handleSimulateAlert()}
          size="sm"
          variant="danger-soft"
        >
          <View className="flex-row items-center gap-1">
            <Ionicons color="#EF4444" name="notifications-outline" size={15} />
            <Button.Label>Sim Alert</Button.Label>
          </View>
        </Button>
      </View>

      {/* X-Ray Any Solana Wallet (Read-Only) Collapsible Bar + Clipboard Paste */}
      <Card className="gap-3 p-3.5">
        <View className="flex-row items-center justify-between gap-2">
          <Pressable
            accessibilityRole="button"
            className="flex-1 flex-row items-center gap-2"
            onPress={() => setXrayExpanded((v) => !v)}
          >
            <Ionicons color={tintColor} name="eye-outline" size={18} />
            <Text className="flex-1 text-xs font-bold text-neutral-900 dark:text-white" numberOfLines={1}>
              X-Ray Any Solana Wallet (Read-Only)
            </Text>
            <Ionicons
              color="#9CA3AF"
              name={xrayExpanded ? 'chevron-up' : 'chevron-down'}
              size={16}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            className="flex-row items-center gap-1 rounded-lg border border-neutral-300 px-2.5 py-1 dark:border-neutral-700"
            onPress={() => void handlePasteAndScan()}
          >
            <Ionicons color={tintColor} name="clipboard-outline" size={13} />
            <Text className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">
              Paste Mint
            </Text>
          </Pressable>
        </View>

        {xrayExpanded ? (
          <View className="gap-2.5 border-t border-neutral-200/70 pt-2.5 dark:border-neutral-800">
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              className="rounded-xl border border-neutral-300 bg-neutral-50 px-3 py-2 text-xs text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
              onChangeText={setXrayInput}
              placeholder="Paste any public Solana wallet address..."
              placeholderTextColor="#6B7280"
              value={xrayInput}
            />
            <View className="flex-row flex-wrap gap-2">
              {XRAY_PRESETS.map((preset) => (
                <Pressable
                  key={preset.address}
                  accessibilityRole="button"
                  className="rounded-lg border border-neutral-300 px-2.5 py-1 dark:border-neutral-700"
                  onPress={() => handleInspectXray(preset.address)}
                >
                  <Text className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">
                    {preset.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View className="flex-row gap-2">
              <Button
                className="flex-1"
                onPress={() => handleInspectXray(xrayInput)}
                size="sm"
                variant="primary"
              >
                <Button.Label>Inspect Wallet</Button.Label>
              </Button>
              {xrayOwner ? (
                <Button
                  onPress={() => {
                    setXrayOwner(null)
                    setXrayInput('')
                  }}
                  size="sm"
                  variant="outline"
                >
                  <Button.Label>Clear X-Ray</Button.Label>
                </Button>
              ) : null}
            </View>
          </View>
        ) : null}
      </Card>

      {/* Error State */}
      {portfolioQuery.isError ? (
        <Card className="gap-2 border border-red-500/40 p-4">
          <Text className="text-sm font-bold text-red-500">Could not reach Exit Alarm API</Text>
          <Text className="text-xs text-neutral-600 dark:text-neutral-300">
            {formatError(portfolioQuery.error)}
          </Text>
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            Check your Worker URL in Settings (default local dev: adb reverse tcp:8787 tcp:8787).
          </Text>
          <Button onPress={() => void portfolioQuery.refetch()} size="sm" variant="outline">
            <Button.Label>Retry</Button.Label>
          </Button>
        </Card>
      ) : null}

      {/* Loading State */}
      {portfolioQuery.isLoading ? (
        <View className="items-center gap-2 py-8">
          <ActivityIndicator color={tintColor} size="large" />
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            Scanning SPL balances & live CoinGecko onchain telemetry...
          </Text>
        </View>
      ) : null}

      {/* Empty Connected Wallet -> 1-Tap Judge Demo Watchlist CTA */}
      {!portfolioQuery.isLoading && portfolio && portfolio.tokens.length === 0 && !demoMode ? (
        <Card className="gap-3 border border-amber-500/40 p-5">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#EAB308" name="sparkles-outline" size={20} />
            <Card.Title className="text-lg font-bold">No SPL Tokens in Wallet</Card.Title>
          </View>
          <Card.Description className="leading-relaxed">
            Connected wallet ({chain.replace('solana:', '')}) holds 0 SPL tokens. Tap below to load real Solana mints (BONK, WIF, JUP, POPCAT + a live fresh high-risk pool) with 100% live CoinGecko API data.
          </Card.Description>
          <Button onPress={() => setDemoMode(true)} variant="primary">
            <Button.Label>Load Demo Watchlist (Live CoinGecko)</Button.Label>
          </Button>
        </Card>
      ) : null}

      {/* Token Watchlist */}
      {portfolio && portfolio.tokens.length > 0 ? (
        <View className="gap-3">
          <View className="flex-row items-center justify-between px-1">
            <Text className="text-xs font-bold tracking-wider text-neutral-500 dark:text-neutral-400">
              {xrayOwner
                ? 'X-RAY HOLDINGS (READ-ONLY)'
                : demoMode
                  ? 'DEMO WATCHLIST (LIVE DATA)'
                  : 'AUTO-WATCHED HOLDINGS'}
            </Text>
            <Text className="text-xs text-neutral-500 dark:text-neutral-400">
              Sorted by Risk ↓
            </Text>
          </View>

          {portfolio.tokens.map((token) => (
            <TokenRowCard
              key={token.mint}
              onPress={() =>
                router.push({
                  pathname: '/token/[mint]',
                  params: {
                    mint: token.mint,
                    rawBalance: token.rawBalance,
                    uiBalance: String(token.uiBalance),
                    programType: token.programType,
                  },
                })
              }
              token={token}
            />
          ))}
        </View>
      ) : null}

      <CoinGeckoAttribution source={portfolio?.source} />
    </ScrollView>
  )
}
