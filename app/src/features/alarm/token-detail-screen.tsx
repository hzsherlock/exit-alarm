import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useToast } from 'heroui-native/toast'
import { ActivityIndicator, Linking, RefreshControl, ScrollView, Text, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { useHasSeekerGenesisToken } from '@/features/wallet/data-access/use-has-seeker-genesis-token'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'
import { fetchTokenDetail, registerAlertRules } from './api-client'
import { $alertRules, $demoMode, $seekerProByWallet, setPriceFloor } from './store'
import { CoinGeckoAttribution } from './ui/coingecko-attribution'
import { asciiUpper, formatPercent, formatPriceUsd, formatUsdCompact } from './ui/format'
import { MiniOhlcvChart } from './ui/mini-ohlcv-chart'
import { RiskGauge } from './ui/risk-gauge'

export function TokenDetailScreen() {
  const { mint, rawBalance, uiBalance, programType } = useLocalSearchParams<{
    mint: string
    rawBalance?: string
    uiBalance?: string
    programType?: string
  }>()
  const router = useRouter()
  const { tintColor } = useTheme()
  const { toast } = useToast()
  const { account } = useMobileWallet()
  const rules = useStore($alertRules)
  const seekerProMap = useStore($seekerProByWallet)
  const sgtQuery = useHasSeekerGenesisToken(
    account?.address ?? ('11111111111111111111111111111111' as never),
  )
  const isSeekerPro = Boolean(account && (seekerProMap[account.address.toString()] || sgtQuery.data))

  const tokenMint = Array.isArray(mint) ? mint[0] : (mint ?? '')
  const activeFloor = rules.priceThresholds?.[tokenMint] ?? null
  const parsedUiBalance = Number(Array.isArray(uiBalance) ? uiBalance[0] : uiBalance) || 0
  const resolvedProgramType =
    (Array.isArray(programType) ? programType[0] : programType) ||
    ($demoMode.get() ? 'demo-watchlist' : undefined)

  function handleSetPriceFloor(target: number | null) {
    if (target !== null) {
      const maxFloors = isSeekerPro ? 30 : 5
      const existing = rules.priceThresholds ?? {}
      const isAlreadySet = Object.prototype.hasOwnProperty.call(existing, tokenMint)
      if (!isAlreadySet && Object.keys(existing).length >= maxFloors) {
        toast.show({
          label: `Standard Shield Limit (${maxFloors}/${maxFloors} Price Floors)`,
          description: 'Verify your Seeker Genesis Token (SGT) in Settings to unlock up to 30 floors.',
          placement: 'top',
          variant: 'warning',
        })
        return
      }
    }
    setPriceFloor(tokenMint, target)
    if (account) {
      void registerAlertRules({
        owner: account.address.toString(),
        rules: $alertRules.get(),
      }).catch(() => {
        // Silent background sync
      })
    }
  }

  const detailQuery = useQuery({
    queryKey: ['exit-alarm-token-detail', tokenMint],
    enabled: Boolean(tokenMint),
    staleTime: 30_000,
    queryFn: () => fetchTokenDetail(tokenMint),
  })

  const data = detailQuery.data

  if (detailQuery.isLoading) {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-white dark:bg-black">
        <ActivityIndicator color={tintColor} size="large" />
        <Text className="text-sm text-neutral-500 dark:text-neutral-400">
          Loading live risk report & OHLCV chart...
        </Text>
      </View>
    )
  }

  if (detailQuery.isError || !data) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-white px-6 dark:bg-black">
        <Ionicons color="#EF4444" name="alert-circle-outline" size={36} />
        <Text className="text-center text-base font-bold text-neutral-900 dark:text-white">
          Failed to load token risk report
        </Text>
        <Text className="text-center text-xs text-neutral-500 dark:text-neutral-400">
          {detailQuery.error ? formatError(detailQuery.error) : 'Token not found.'}
        </Text>
        <Button onPress={() => void detailQuery.refetch()} variant="outline">
          <Button.Label>Retry</Button.Label>
        </Button>
      </View>
    )
  }

  const primaryPool = data.topPools[0] ?? null
  const change1hColor =
    data.priceChange1hPct === null ? '#9CA3AF' : data.priceChange1hPct >= 0 ? '#22C55E' : '#EF4444'

  const isHeldBag = parsedUiBalance > 0
  const simBagUi = isHeldBag ? parsedUiBalance : data.priceUsd > 0 ? 100 / data.priceUsd : 0
  const spotUsd = simBagUi * data.priceUsd
  const sellSideDepthUsd = data.liquidityUsd / 2
  const estRealizableUsd =
    sellSideDepthUsd > 0 && spotUsd > 0
      ? ((sellSideDepthUsd * spotUsd) / (sellSideDepthUsd + spotUsd)) * 0.997
      : 0
  const haircutPct = spotUsd > 0 ? Math.max(0, ((spotUsd - estRealizableUsd) / spotUsd) * 100) : 0
  const haircutColor =
    haircutPct >= 20 ? '#EF4444' : haircutPct >= 5 ? '#EAB308' : '#22C55E'
  const lp = data.liquidityEvents
  const t22 = data.token2022

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="gap-4 px-4 py-3 pb-12"
      refreshControl={
        <RefreshControl
          onRefresh={() => void detailQuery.refetch()}
          refreshing={detailQuery.isRefetching}
          tintColor={tintColor}
        />
      }
    >
      {/* Header Summary Card with Circular SVG Risk Gauge */}
      <Card className="gap-3.5 p-4">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1 gap-1">
            <Text className="text-2xl font-extrabold text-neutral-900 dark:text-white">
              {data.symbol}
            </Text>
            <Text className="text-xs text-neutral-500 dark:text-neutral-400">
              {`${data.name} · ${ellipsify(data.mint, 6)}`}
            </Text>
            <Text className="pt-1 text-2xl font-bold text-neutral-900 dark:text-white">
              {formatPriceUsd(data.priceUsd)}
            </Text>
            <View className="flex-row items-center gap-3">
              <Text style={{ color: change1hColor, fontSize: 12, fontWeight: '700' }}>
                {`1h: ${formatPercent(data.priceChange1hPct)}`}
              </Text>
              <Text className="text-xs text-neutral-500 dark:text-neutral-400">
                {`24h: ${formatPercent(data.priceChange24hPct)}`}
              </Text>
            </View>
          </View>
          <RiskGauge level={data.risk.level} score={data.risk.score} size={92} strokeWidth={9} />
        </View>

        <Text className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
          {data.risk.summary}
        </Text>

        <Button
          onPress={() =>
            router.push({
              pathname: '/exit/[mint]',
              params: {
                mint: data.mint,
                symbol: data.symbol,
                decimals: String(data.decimals),
                priceUsd: String(data.priceUsd),
                rawBalance: rawBalance ?? '',
                uiBalance: uiBalance ?? '',
                ...(resolvedProgramType ? { programType: resolvedProgramType } : {}),
                riskScore: String(data.risk.score),
              },
            })
          }
          size="lg"
          variant="danger"
        >
          <View className="flex-row items-center gap-2">
            <Ionicons color="#FFFFFF" name="flash" size={18} />
            <Button.Label>{`Exit ${data.symbol} to USDC`}</Button.Label>
          </View>
        </Button>
      </Card>

      {/* 3-Number Exit Honesty Card */}
      <Card className="gap-2.5 p-4">
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#22C55E" name="scale-outline" size={18} />
            <Text className="text-xs font-bold tracking-wider text-neutral-500 dark:text-neutral-400">
              3-NUMBER EXIT REALITY
            </Text>
          </View>
          <View className="rounded-md bg-neutral-200 px-2 py-0.5 dark:bg-neutral-800">
            <Text className="text-[10px] font-bold text-neutral-700 dark:text-neutral-300">
              {isHeldBag ? 'Your Position' : 'Simulated $100 Exit'}
            </Text>
          </View>
        </View>
        <View className="flex-row items-start justify-between border-t border-neutral-200/70 pt-2.5 dark:border-neutral-800">
          <View>
            <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">Spot Mark</Text>
            <Text className="text-sm font-bold text-neutral-900 dark:text-white">
              {formatUsdCompact(spotUsd)}
            </Text>
          </View>
          <View>
            <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">Pool Liquidity</Text>
            <Text className="text-sm font-bold text-neutral-900 dark:text-white">
              {formatUsdCompact(data.liquidityUsd)}
            </Text>
            <Text className="text-[10px] text-neutral-500 dark:text-neutral-400">
              {`Sell depth: ${formatUsdCompact(sellSideDepthUsd)}`}
            </Text>
          </View>
          <View className="items-end">
            <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">Est. Real Exit</Text>
            <Text className="text-sm font-extrabold text-neutral-900 dark:text-white">
              {`~${formatUsdCompact(estRealizableUsd)}`}
            </Text>
            <Text style={{ color: haircutColor, fontSize: 11, fontWeight: '800' }}>
              {`-${haircutPct.toFixed(1)}% haircut`}
            </Text>
          </View>
        </View>
      </Card>

      {/* User-Defined Price Floor Alarm */}
      <Card className="gap-2.5 p-4">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <Ionicons color="#EAB308" name="trending-down-outline" size={18} />
            <Text className="text-sm font-bold text-neutral-900 dark:text-white">
              Price Floor Alarm
            </Text>
          </View>
          <Text className="text-xs font-semibold text-amber-500">
            {activeFloor ? `Armed @ ${formatPriceUsd(activeFloor)}` : 'Not armed'}
          </Text>
        </View>
        <View className="flex-row gap-2">
          {([15, 25, 40] as const).map((dropPct) => {
            const target = data.priceUsd * (1 - dropPct / 100)
            const isActive = activeFloor !== null && Math.abs(activeFloor - target) / Math.max(target, 1e-12) < 0.03
            return (
              <Button
                key={dropPct}
                className="flex-1"
                onPress={() => handleSetPriceFloor(target)}
                size="sm"
                variant={isActive ? 'primary' : 'outline'}
              >
                <Button.Label>{`-${dropPct}%`}</Button.Label>
              </Button>
            )
          })}
          {activeFloor ? (
            <Button onPress={() => handleSetPriceFloor(null)} size="sm" variant="danger-soft">
              <Button.Label>Off</Button.Label>
            </Button>
          ) : null}
        </View>
      </Card>

      {/* Mini OHLCV Chart */}
      <Card className="p-4">
        <MiniOhlcvChart candles={data.ohlcv} />
      </Card>

      {/* Plain-Language Risk Factors */}
      <Card className="gap-3 p-4">
        <Text className="text-sm font-bold tracking-wide text-neutral-900 dark:text-white">
          RISK BREAKDOWN (0–100 HEURISTIC)
        </Text>
        {data.risk.factors.map((factor) => {
          const factorColor =
            factor.severity === 'danger'
              ? '#EF4444'
              : factor.severity === 'warning'
                ? '#EAB308'
                : '#22C55E'
          return (
            <View
              key={factor.id}
              className="gap-1 rounded-xl border border-neutral-200 p-3 dark:border-neutral-800"
            >
              <View className="flex-row items-center justify-between gap-2">
                <Text className="flex-1 text-sm font-semibold text-neutral-900 dark:text-white">
                  {factor.label}
                </Text>
                <Text style={{ color: factorColor, fontSize: 12, fontWeight: '800' }}>
                  {factor.points > 0 ? `+${factor.points} pts` : 'SAFE'}
                </Text>
              </View>
              <Text className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                {factor.explanation}
              </Text>
            </View>
          )
        })}
      </Card>

      {/* Contract & Token-2022 Extension Forensics */}
      {t22 ? (
        <Card className="gap-2.5 p-4">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-row items-center gap-2">
              <Ionicons
                color={t22.program === 'token-2022' ? '#A855F7' : '#22C55E'}
                name="shield-half-outline"
                size={18}
              />
              <Text className="text-xs font-bold tracking-wider text-neutral-500 dark:text-neutral-400">
                CONTRACT & TOKEN-2022 FORENSICS
              </Text>
            </View>
            <View
              className={`rounded-md px-2 py-0.5 ${
                t22.program === 'token-2022'
                  ? 'bg-purple-500/15'
                  : 'bg-neutral-200 dark:bg-neutral-800'
              }`}
            >
              <Text
                className={`text-[10px] font-bold ${
                  t22.program === 'token-2022'
                    ? 'text-purple-500 dark:text-purple-400'
                    : 'text-neutral-700 dark:text-neutral-300'
                }`}
              >
                {asciiUpper(t22.program)}
              </Text>
            </View>
          </View>
          <View className="flex-row flex-wrap gap-2.5">
            <MetricTile
              label="Permanent Delegate"
              value={t22.permanentDelegate ? `ACTIVE (${ellipsify(t22.permanentDelegate, 4)})` : 'NONE (SAFE)'}
              danger={Boolean(t22.permanentDelegate)}
            />
            <MetricTile
              label="Transfer Hook"
              value={t22.transferHookProgram ? `HOOK (${ellipsify(t22.transferHookProgram, 4)})` : 'NONE'}
              danger={Boolean(t22.transferHookProgram)}
            />
            <MetricTile
              label="Transfer Fee"
              value={
                t22.transferFeeBps !== null && t22.transferFeeBps > 0
                  ? `${(t22.transferFeeBps / 100).toFixed(2)}% TAX`
                  : '0% (NONE)'
              }
              danger={(t22.transferFeeBps ?? 0) >= 500}
            />
            <MetricTile
              label="Account Transferability"
              value={
                t22.nonTransferable
                  ? 'NON-TRANSFERABLE'
                  : t22.defaultAccountFrozen
                    ? 'DEFAULT FROZEN'
                    : 'TRANSFERABLE'
              }
              danger={t22.defaultAccountFrozen || t22.nonTransferable}
            />
          </View>
        </Card>
      ) : null}

      {/* On-Chain LP Removal Proof (24h · CoinGecko Pro) */}
      <Card className="gap-2.5 p-4">
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-2">
            <Ionicons
              color={lp?.supported && lp.removals24hCount > 0 ? '#EF4444' : '#3B82F6'}
              name="water-outline"
              size={18}
            />
            <Text className="text-xs font-bold tracking-wider text-neutral-500 dark:text-neutral-400">
              ON-CHAIN LP REMOVAL PROOF (24H)
            </Text>
          </View>
          <View
            className={`rounded-md px-2 py-0.5 ${
              lp?.supported ? 'bg-green-500/15' : 'bg-neutral-200 dark:bg-neutral-800'
            }`}
          >
            <Text
              className={`text-[10px] font-bold ${
                lp?.supported
                  ? 'text-green-600 dark:text-green-400'
                  : 'text-neutral-600 dark:text-neutral-400'
              }`}
            >
              {lp?.supported ? 'INDEXED' : 'DEX COVERAGE'}
            </Text>
          </View>
        </View>

        {lp?.supported ? (
          <View className="gap-2.5">
            <View className="flex-row flex-wrap gap-2.5">
              <MetricTile
                label="24h LP Removals"
                value={String(lp.removals24hCount)}
                danger={lp.removals24hCount > 0}
              />
              <MetricTile
                label="24h Pulled USD"
                value={formatUsdCompact(lp.removed24hUsd)}
                danger={lp.removed24hUsd > 0}
              />
              <MetricTile
                label="Deployer LP Pull"
                value={lp.deployerPulledLiquidity ? 'DETECTED (CRITICAL)' : 'None Matched'}
                danger={lp.deployerPulledLiquidity}
              />
            </View>
            <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {lp.coverageNote}
            </Text>
            {lp.latestRemovalTx ? (
              <Button
                onPress={() => void Linking.openURL(`https://solscan.io/tx/${lp.latestRemovalTx}`)}
                size="sm"
                variant="outline"
              >
                <View className="flex-row items-center gap-1.5">
                  <Ionicons color={tintColor} name="open-outline" size={14} />
                  <Button.Label>View LP Removal TX on Solscan ↗</Button.Label>
                </View>
              </Button>
            ) : null}
          </View>
        ) : (
          <Text className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            {lp?.coverageNote ?? 'LP event history not indexed for this DEX pool.'}
          </Text>
        )}
      </Card>

      {/* Onchain Security & Liquidity Grid */}
      <Card className="gap-3 p-4">
        <Text className="text-sm font-bold tracking-wide text-neutral-900 dark:text-white">
          ONCHAIN SECURITY & POOL TELEMETRY
        </Text>
        <View className="flex-row flex-wrap gap-3">
          <MetricTile label="Liquidity" value={formatUsdCompact(data.liquidityUsd)} />
          <MetricTile label="24h Volume" value={formatUsdCompact(data.volume24hUsd)} />
          <MetricTile
            label="Mint Authority"
            value={asciiUpper(data.security.mintAuthority)}
            danger={data.security.mintAuthority === 'yes'}
          />
          <MetricTile
            label="Freeze Authority"
            value={asciiUpper(data.security.freezeAuthority)}
            danger={data.security.freezeAuthority === 'yes'}
          />
          <MetricTile
            label="Top-10 Holders"
            value={
              data.holderDistribution.top10 !== null
                ? `${data.holderDistribution.top10.toFixed(1)}%`
                : 'N/A'
            }
            danger={(data.holderDistribution.top10 ?? 0) > 50}
          />
          <MetricTile
            label="Top Single Whale"
            value={
              data.topSingleWhalePct !== null && data.topSingleWhalePct !== undefined
                ? `${data.topSingleWhalePct.toFixed(1)}%`
                : 'N/A'
            }
            danger={(data.topSingleWhalePct ?? 0) > 20}
          />
          <MetricTile
            label="Total Holders"
            value={data.holdersCount !== null ? data.holdersCount.toLocaleString('en-US') : 'N/A'}
          />
          <MetricTile
            label="1h Buys / Sells"
            value={primaryPool ? `${primaryPool.buys1h} / ${primaryPool.sells1h}` : 'N/A'}
          />
          <MetricTile
            label="GT Score"
            value={data.security.gtScore !== null ? `${data.security.gtScore.toFixed(0)}/100` : 'N/A'}
          />
        </View>
      </Card>

      {/* Recent Trades */}
      {data.recentTrades.length > 0 ? (
        <Card className="gap-2.5 p-4">
          <Text className="text-sm font-bold tracking-wide text-neutral-900 dark:text-white">
            RECENT DEX TRADES (TOP POOL)
          </Text>
          {data.recentTrades.slice(0, 6).map((trade, idx) => (
            <View
              key={`${trade.txHash}-${idx}`}
              className="flex-row items-center justify-between border-t border-neutral-200/60 pt-2 dark:border-neutral-800"
            >
              <Text
                style={{
                  color: trade.kind === 'buy' ? '#22C55E' : '#EF4444',
                  fontSize: 12,
                  fontWeight: '800',
                  width: 42,
                }}
              >
                {asciiUpper(trade.kind)}
              </Text>
              <Text className="flex-1 text-xs text-neutral-700 dark:text-neutral-300">
                {formatUsdCompact(trade.volumeUsd)}
              </Text>
              <Text className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                {formatPriceUsd(trade.priceUsd)}
              </Text>
            </View>
          ))}
        </Card>
      ) : null}

      <CoinGeckoAttribution source={data.source} />
    </ScrollView>
  )
}

function MetricTile({
  label,
  value,
  danger = false,
}: {
  label: string
  value: string
  danger?: boolean
}) {
  return (
    <View className="min-w-[45%] flex-1 rounded-xl bg-neutral-100 p-3 dark:bg-neutral-900">
      <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">{label}</Text>
      <Text
        className={`mt-0.5 text-sm font-bold ${
          danger ? 'text-red-500' : 'text-neutral-900 dark:text-white'
        }`}
      >
        {value}
      </Text>
    </View>
  )
}
