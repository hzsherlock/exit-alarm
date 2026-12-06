import { Text, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import type { RiskLevel } from '../types'
import { riskColorHex } from './format'

export function RiskGauge({
  score,
  level,
  size = 86,
  strokeWidth = 8,
}: {
  score: number
  level: RiskLevel
  size?: number
  strokeWidth?: number
}) {
  const clamped = Math.min(100, Math.max(0, Math.round(score)))
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const progress = Math.max(0.04, clamped / 100)
  const strokeDashoffset = circumference * (1 - progress)
  const color = riskColorHex(clamped)

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg height={size} width={size}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          fill="none"
          r={radius}
          stroke="#27272A"
          strokeWidth={strokeWidth}
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          fill="none"
          origin={`${size / 2}, ${size / 2}`}
          r={radius}
          rotation={-90}
          stroke={color}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          strokeWidth={strokeWidth}
        />
      </Svg>
      <View style={{ position: 'absolute', alignItems: 'center' }}>
        <Text style={{ color, fontSize: size * 0.24, fontWeight: '800', lineHeight: size * 0.27 }}>
          {clamped}
        </Text>
        <Text style={{ color: '#9CA3AF', fontSize: Math.max(9, size * 0.11), fontWeight: '700' }}>
          {level}
        </Text>
      </View>
    </View>
  )
}
