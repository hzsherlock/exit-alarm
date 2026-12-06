import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'
import { fetchTokenDetail } from './api-client'
import { $alertRules, setPriceFloor } from './store'
import { CoinGeckoAttribution } from './ui/coingecko-attribution'
import { formatPercent, formatPriceUsd, formatUsdCompact } from './ui/format'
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
  const rules = useStore($alertRules)

  const tokenMint = Array.isArray(mint) ? mint[0] : (mint ?? '')
  const activeFloor = rules.priceThresholds?.[tokenMint] ?? null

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
                programType: programType ?? 'demo-watchlist',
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
                onPress={() => setPriceFloor(tokenMint, target)}
                size="sm"
                variant={isActive ? 'primary' : 'outline'}
              >
                <Button.Label>{`-${dropPct}%`}</Button.Label>
              </Button>
            )
          })}
          {activeFloor ? (
            <Button onPress={() => setPriceFloor(tokenMint, null)} size="sm" variant="danger-soft">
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
        <Text className="text-sm font-bold tracking-wide text-neutral-900 uppercase dark:text-white">
          Risk Breakdown (0–100 Heuristic)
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

      {/* Onchain Security & Liquidity Grid */}
      <Card className="gap-3 p-4">
        <Text className="text-sm font-bold tracking-wide text-neutral-900 uppercase dark:text-white">
          Onchain Security & Pool Telemetry
        </Text>
        <View className="flex-row flex-wrap gap-3">
          <MetricTile label="Liquidity" value={formatUsdCompact(data.liquidityUsd)} />
          <MetricTile label="24h Volume" value={formatUsdCompact(data.volume24hUsd)} />
          <MetricTile
            label="Mint Authority"
            value={data.security.mintAuthority.toUpperCase()}
            danger={data.security.mintAuthority === 'yes'}
          />
          <MetricTile
            label="Freeze Authority"
            value={data.security.freezeAuthority.toUpperCase()}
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
          <Text className="text-sm font-bold tracking-wide text-neutral-900 uppercase dark:text-white">
            Recent DEX Trades (Top Pool)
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
                {trade.kind.toUpperCase()}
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
