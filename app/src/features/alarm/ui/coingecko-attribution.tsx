import Ionicons from '@expo/vector-icons/Ionicons'
import { Linking, Pressable, Text, View } from 'react-native'
import { ATTRIBUTION_TEXT } from '../types'

const COINGECKO_API_URL = 'https://www.coingecko.com/en/api'

export function CoinGeckoAttribution({ source: _source }: { source?: string }) {
  return (
    <Pressable
      accessibilityLabel="Data by CoinGecko API"
      accessibilityRole="link"
      onPress={() => void Linking.openURL(COINGECKO_API_URL)}
    >
      <View className="flex-row items-center justify-between rounded-xl border border-neutral-200 bg-neutral-100/70 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-900/80">
        <View className="flex-row items-center gap-2">
          <Ionicons color="#22C55E" name="shield-checkmark-outline" size={14} />
          <Text className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
            {ATTRIBUTION_TEXT}
          </Text>
        </View>
        <View className="flex-row items-center gap-1">
          <Text className="text-xs text-neutral-500 dark:text-neutral-400">Onchain Live</Text>
          <Ionicons color="#9CA3AF" name="open-outline" size={12} />
        </View>
      </View>
    </Pressable>
  )
}
