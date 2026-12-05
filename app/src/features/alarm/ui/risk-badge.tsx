import { Text, View } from 'react-native'
import type { RiskLevel } from '../types'
import { riskColorHex } from './format'

export function RiskBadge({
  score,
  level,
  compact = false,
}: {
  score: number
  level: RiskLevel
  compact?: boolean
}) {
  const color = riskColorHex(score)

  return (
    <View
      style={{
        backgroundColor: `${color}22`,
        borderColor: `${color}66`,
        borderWidth: 1,
        borderRadius: 999,
        paddingHorizontal: compact ? 8 : 10,
        paddingVertical: compact ? 3 : 4,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
      }}
    >
      <View
        style={{
          width: 7,
          height: 7,
          borderRadius: 4,
          backgroundColor: color,
        }}
      />
      <Text
        style={{
          color,
          fontSize: compact ? 11 : 12,
          fontWeight: '700',
          letterSpacing: 0.4,
        }}
      >
        {`${score}/100 · ${level}`}
      </Text>
    </View>
  )
}
