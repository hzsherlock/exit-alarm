import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { formatError } from '@/features/wallet/util/format-error'
import { fetchThreatRadar } from './api-client'
import { $demoMode } from './store'
import { CoinGeckoAttribution } from './ui/coingecko-attribution'
import { formatPercent, formatPriceUsd, formatUsdCompact } from './ui/format'
import { RiskBadge } from './ui/risk-badge'

const BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

const QUICK_MINTS = [
  { label: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
  { label: 'WIF', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm' },
  { label: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  { label: 'POPCAT', mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr' },
] as const

export function ThreatRadarScreen() {
  const router = useRouter()
  const { tintColor } = useTheme()
  const [mintInput, setMintInput] = useState('')
  const [mintError, setMintError] = useState<string | null>(null)
  const [tab, setTab] = useState<'new' | 'trending'>('new')

  const radarQuery = useQuery({
    queryKey: ['exit-alarm-threat-radar'],
    staleTime: 45_000,
    queryFn: fetchThreatRadar,
  })

  function handleScanMint(raw: string) {
    const trimmed = raw.trim()
    if (!BASE58_REGEX.test(trimmed)) {
      setMintError('Enter a valid Solana SPL mint address (32–44 base58 characters).')
      return
    }
    setMintError(null)
    router.push({
      pathname: '/token/[mint]',
      params: {
        mint: trimmed,
        ...($demoMode.get() ? { programType: 'demo-watchlist' } : {}),
      },
    })
  }

  const items = tab === 'new' ? (radarQuery.data?.newPools ?? []) : (radarQuery.data?.trendingPools ?? [])

  return (
    <ScrollView
      className="flex-1 bg-white dark:bg-black"
      contentContainerClassName="gap-4 px-4 py-3 pb-12"
      refreshControl={
        <RefreshControl
          onRefresh={() => void radarQuery.refetch()}
          refreshing={radarQuery.isRefetching}
          tintColor={tintColor}
        />
      }
    >
      {/* Scan Any Mint Card */}
      <Card className="gap-3 p-4">
        <View className="flex-row items-center gap-2">
          <Ionicons color="#EF4444" name="scan-outline" size={20} />
          <Text className="text-base font-bold text-neutral-900 dark:text-white">
            Scan Any Solana Token Mint
          </Text>
        </View>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          className="rounded-xl border border-neutral-300 bg-neutral-50 px-3 py-2.5 text-xs text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
          onChangeText={(t) => {
            setMintInput(t)
            if (mintError) setMintError(null)
          }}
          placeholder="Paste SPL or Token-2022 mint address..."
          placeholderTextColor="#6B7280"
          value={mintInput}
        />
        {mintError ? <Text className="text-xs text-red-500">{mintError}</Text> : null}

        <Button onPress={() => handleScanMint(mintInput)} size="sm" variant="primary">
          <View className="flex-row items-center gap-1.5">
            <Ionicons color="#FFFFFF" name="shield-checkmark-outline" size={16} />
            <Button.Label>Run Live Rug Risk Scan</Button.Label>
          </View>
        </Button>

        <View className="flex-row flex-wrap gap-2 pt-1">
          {QUICK_MINTS.map((item) => (
            <Pressable
              key={item.mint}
              className="rounded-lg border border-neutral-300 px-2.5 py-1 dark:border-neutral-700"
              onPress={() => handleScanMint(item.mint)}
            >
              <Text className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Card>

      {/* Radar Feed Switcher */}
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          onPress={() => setTab('new')}
          size="sm"
          variant={tab === 'new' ? 'danger' : 'outline'}
        >
          <Button.Label>Fresh Pools (High Risk)</Button.Label>
        </Button>
        <Button
          className="flex-1"
          onPress={() => setTab('trending')}
          size="sm"
          variant={tab === 'trending' ? 'primary' : 'outline'}
        >
          <Button.Label>Trending Solana</Button.Label>
        </Button>
      </View>

      {radarQuery.isLoading ? (
        <View className="items-center gap-2 py-8">
          <ActivityIndicator color={tintColor} size="large" />
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            Scanning live Solana DEX pools via CoinGecko Pro...
          </Text>
        </View>
      ) : radarQuery.isError ? (
        <Card className="gap-2 border border-red-500/40 p-4">
          <Text className="text-sm font-bold text-red-500">Radar unavailable</Text>
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">
            {formatError(radarQuery.error)}
          </Text>
          <Button onPress={() => void radarQuery.refetch()} size="sm" variant="outline">
            <Button.Label>Retry</Button.Label>
          </Button>
        </Card>
      ) : (
        <View className="gap-3">
          {items.map((pool) => {
            const ageText =
              pool.poolAgeHours === null
                ? '—'
                : pool.poolAgeHours < 1
                  ? `${Math.max(1, Math.round(pool.poolAgeHours * 60))}m old`
                  : `${pool.poolAgeHours.toFixed(1)}h old`
            const changeColor =
              pool.priceChange1hPct === null
                ? '#9CA3AF'
                : pool.priceChange1hPct >= 0
                  ? '#22C55E'
                  : '#EF4444'

            return (
              <Pressable
                key={`${pool.category}-${pool.mint}`}
                onPress={() =>
                  router.push({
                    pathname: '/token/[mint]',
                    params: {
                      mint: pool.mint,
                      ...($demoMode.get() ? { programType: 'demo-watchlist' } : {}),
                    },
                  })
                }
              >
                <Card className="gap-2.5 p-4">
                  <View className="flex-row items-center justify-between gap-2">
                    <View className="flex-1">
                      <Text className="text-base font-bold text-neutral-900 dark:text-white" numberOfLines={1}>
                        {pool.symbol}
                      </Text>
                      <Text className="text-xs text-neutral-500 dark:text-neutral-400" numberOfLines={1}>
                        {`${pool.dex} · ${ageText}`}
                      </Text>
                    </View>
                    <RiskBadge compact level={pool.risk.level} score={pool.risk.score} />
                  </View>

                  <View className="flex-row items-center justify-between border-t border-neutral-200/70 pt-2 dark:border-neutral-800">
                    <View>
                      <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">Price / 1h</Text>
                      <View className="flex-row items-center gap-1.5">
                        <Text className="text-xs font-bold text-neutral-900 dark:text-white">
                          {formatPriceUsd(pool.priceUsd)}
                        </Text>
                        <Text style={{ color: changeColor, fontSize: 11, fontWeight: '700' }}>
                          {formatPercent(pool.priceChange1hPct)}
                        </Text>
                      </View>
                    </View>
                    <View>
                      <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">Liquidity</Text>
                      <Text className="text-xs font-bold text-neutral-900 dark:text-white">
                        {formatUsdCompact(pool.liquidityUsd)}
                      </Text>
                    </View>
                    <View className="items-end">
                      <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">1h B / S</Text>
                      <Text className="text-xs font-bold text-neutral-900 dark:text-white">
                        {`${pool.buys1h} / ${pool.sells1h}`}
                      </Text>
                    </View>
                  </View>
                </Card>
              </Pressable>
            )
          })}
        </View>
      )}

      <CoinGeckoAttribution source={radarQuery.data?.source} />
    </ScrollView>
  )
}
