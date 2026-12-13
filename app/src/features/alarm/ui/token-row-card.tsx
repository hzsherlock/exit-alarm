import Ionicons from '@expo/vector-icons/Ionicons'
import { Card } from 'heroui-native/card'
import { Pressable, Text, View } from 'react-native'
import type { TokenHolding } from '../types'
import { formatPercent, formatPriceUsd, formatTokenBalance, formatUsdCompact } from './format'
import { RiskBadge } from './risk-badge'

export function TokenRowCard({
  token,
  onPress,
}: {
  token: TokenHolding
  onPress: () => void
}) {
  const change1h = token.priceChange1hPct
  const changeColor =
    change1h === null ? '#9CA3AF' : change1h >= 0 ? '#22C55E' : '#EF4444'

  const spot = token.exitReality?.spotValueUsd ?? token.usdValue
  const sellSideDepth = token.liquidityUsd / 2
  const realizable = token.exitReality
    ? token.exitReality.estRealizableUsd
    : sellSideDepth > 0 && spot > 0
      ? ((sellSideDepth * spot) / (sellSideDepth + spot)) * 0.997
      : 0
  const haircut = token.exitReality
    ? token.exitReality.estHaircutPct
    : spot > 0
      ? Math.max(0, ((spot - realizable) / spot) * 100)
      : 0
  const haircutColor =
    haircut >= 20 ? '#EF4444' : haircut >= 5 ? '#EAB308' : '#22C55E'

  return (
    <Pressable accessibilityRole="button" onPress={onPress}>
      <Card className="gap-3 p-4">
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-1">
            <View className="flex-row flex-wrap items-center gap-1.5">
              <Text className="text-lg font-bold text-neutral-900 dark:text-white" numberOfLines={1}>
                {token.symbol}
              </Text>
              {token.programType === 'token-2022' ? (
                <View className="rounded-md bg-purple-500/15 px-1.5 py-0.5">
                  <Text className="text-[10px] font-bold text-purple-500 dark:text-purple-400">
                    TOKEN-2022
                  </Text>
                </View>
              ) : null}
              {token.programType === 'demo-watchlist' ? (
                <View className="rounded-md bg-amber-500/15 px-1.5 py-0.5">
                  <Text className="text-[10px] font-semibold text-amber-500">DEMO LIVE</Text>
                </View>
              ) : null}
            </View>
            <Text className="text-xs text-neutral-500 dark:text-neutral-400" numberOfLines={1}>
              {`${token.name} · ${formatTokenBalance(token.uiBalance)} tokens`}
            </Text>
          </View>
          <RiskBadge compact level={token.risk.level} score={token.risk.score} />
        </View>

        <View className="flex-row items-start justify-between border-t border-neutral-200/70 pt-2.5 dark:border-neutral-800">
          <View>
            <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">Spot Mark</Text>
            <Text className="text-sm font-semibold text-neutral-900 dark:text-white">
              {formatUsdCompact(spot)}
            </Text>
          </View>
          <View>
            <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">Real Exit</Text>
            <View className="flex-row items-center gap-1">
              <Text className="text-sm font-bold text-neutral-900 dark:text-white">
                {`~${formatUsdCompact(realizable)}`}
              </Text>
              <Text style={{ color: haircutColor, fontSize: 11, fontWeight: '700' }}>
                {`-${haircut.toFixed(1)}%`}
              </Text>
            </View>
          </View>
          <View className="items-end">
            <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">Pool Liq</Text>
            <Text className="text-sm font-semibold text-neutral-900 dark:text-white">
              {formatUsdCompact(token.liquidityUsd)}
            </Text>
            <View className="flex-row items-center gap-1">
              <Text className="text-[10px] text-neutral-500 dark:text-neutral-400">
                {formatPriceUsd(token.priceUsd)}
              </Text>
              <Text style={{ color: changeColor, fontSize: 10, fontWeight: '700' }}>
                {formatPercent(change1h)}
              </Text>
            </View>
          </View>
        </View>

        <View className="flex-row items-center justify-between gap-2 rounded-lg bg-neutral-100 px-2.5 py-1.5 dark:bg-neutral-900">
          <Text className="flex-1 text-xs text-neutral-600 dark:text-neutral-300" numberOfLines={1}>
            {token.risk.summary}
          </Text>
          <Ionicons color="#9CA3AF" name="chevron-forward" size={14} />
        </View>
      </Card>
    </Pressable>
  )
}
