import { Text, View } from 'react-native'
import Svg, { Defs, LinearGradient, Polygon, Polyline, Stop } from 'react-native-svg'
import type { OhlcvCandle } from '../types'
import { formatPriceUsd } from './format'

export function MiniOhlcvChart({ candles, height = 110 }: { candles: OhlcvCandle[]; height?: number }) {
  if (!candles || candles.length < 2) {
    return (
      <View className="items-center justify-center rounded-xl border border-neutral-200 py-8 dark:border-neutral-800">
        <Text className="text-xs text-neutral-500 dark:text-neutral-400">
          No hourly OHLCV candles returned for top pool yet.
        </Text>
      </View>
    )
  }

  const width = 320
  const padY = 10
  const closes = candles.map((c) => c.close)
  const minVal = Math.min(...closes)
  const maxVal = Math.max(...closes)
  const range = maxVal - minVal || maxVal * 0.01 || 1

  const isUp = closes[closes.length - 1] >= closes[0]
  const strokeColor = isUp ? '#22C55E' : '#EF4444'

  const points = closes.map((val, idx) => {
    const x = (idx / (closes.length - 1)) * width
    const y = padY + (1 - (val - minVal) / range) * (height - padY * 2)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })

  const linePoints = points.join(' ')
  const areaPoints = `0,${height} ${linePoints} ${width},${height}`

  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between">
        <Text className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
          24h Price Action (Hourly OHLCV)
        </Text>
        <Text className="text-xs text-neutral-500 dark:text-neutral-400">
          {`${formatPriceUsd(minVal)} – ${formatPriceUsd(maxVal)}`}
        </Text>
      </View>
      <View className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50 p-2 dark:border-neutral-800 dark:bg-neutral-950">
        <Svg height={height} preserveAspectRatio="none" viewBox={`0 0 ${width} ${height}`} width="100%">
          <Defs>
            <LinearGradient id="ohlcvFill" x1="0" x2="0" y1="0" y2="1">
              <Stop offset="0%" stopColor={strokeColor} stopOpacity={0.28} />
              <Stop offset="100%" stopColor={strokeColor} stopOpacity={0.02} />
            </LinearGradient>
          </Defs>
          <Polygon fill="url(#ohlcvFill)" points={areaPoints} />
          <Polyline fill="none" points={linePoints} stroke={strokeColor} strokeWidth={2.5} />
        </Svg>
      </View>
    </View>
  )
}
