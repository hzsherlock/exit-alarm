import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Chip } from 'heroui-native/chip'
import { useToast } from 'heroui-native/toast'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { useGetPrimarySkrDomain } from '@/features/wallet/data-access/use-get-primary-skr-domain'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'
import { triggerSimulatedRugAlert } from './notifications'
import { $alertRules, $demoMode, $seekerProByWallet, setDemoMode } from './store'
import { CoinGeckoAttribution } from './ui/coingecko-attribution'
import { asciiUpper, formatUsdCompact } from './ui/format'
import { RiskGauge } from './ui/risk-gauge'
import { TokenRowCard } from './ui/token-row-card'
import { useSkrBalance } from './use-skr-balance'
import { useExitAlarmPortfolio } from './wallet-tokens'
import { configureAndroidBackgroundMonitor, syncAndroidHomeWidget } from './widget-bridge'

export function ExitAlarmPortfolioScreen() {
  const wallet = useMobileWallet()
  const { account, chain, connect, disconnect } = wallet
  const router = useRouter()
  const { tintColor } = useTheme()
  const { toast } = useToast()

  const demoMode = useStore($demoMode)
  const alertRules = useStore($alertRules)
  const seekerProMap = useStore($seekerProByWallet)
  const [simulating, setSimulating] = useState(false)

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

  const highestRiskScore = portfolio?.highestRiskScore ?? 0
  const riskiestToken = portfolio?.tokens?.[0] ?? null
  const highestRiskLevel = riskiestToken?.risk.level ?? 'LOW'

  useEffect(() => {
    syncAndroidHomeWidget(portfolio)
  }, [portfolio])

  useEffect(() => {
    configureAndroidBackgroundMonitor({
      owner: account?.address.toString() ?? 'demo-watchlist',
      demoMode,
      enabled: alertRules.enabled,
    })
  }, [account?.address, demoMode, alertRules.enabled])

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
              {demoMode ? 'DEMO WATCHLIST (LIVE DATA)' : 'AUTO-WATCHED HOLDINGS'}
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
