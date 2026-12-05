import Ionicons from '@expo/vector-icons/Ionicons'
import { Text, View } from 'react-native'
import { ATTRIBUTION_TEXT } from '../types'

export function CoinGeckoAttribution({ source }: { source?: string }) {
  const sourceLabel =
    source === 'coingecko-pro'
      ? 'CoinGecko Onchain Pro'
      : source === 'geckoterminal-keyless'
        ? 'GeckoTerminal Live'
        : 'Onchain Live'

  return (
    <View className="flex-row items-center justify-between rounded-xl border border-neutral-200 bg-neutral-100/70 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-900/80">
      <View className="flex-row items-center gap-2">
        <Ionicons color="#22C55E" name="shield-checkmark-outline" size={14} />
        <Text className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
          {ATTRIBUTION_TEXT}
        </Text>
      </View>
      <Text className="text-xs text-neutral-500 dark:text-neutral-400">{sourceLabel}</Text>
    </View>
  )
}
