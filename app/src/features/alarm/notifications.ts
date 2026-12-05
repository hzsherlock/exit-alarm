import {
  AndroidImportance,
  AndroidNotificationPriority,
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications'
import { Platform } from 'react-native'
import { prependLocalAlert } from './store'
import { type AlertEvent, ATTRIBUTION_TEXT, type TokenHolding } from './types'

const RUG_CHANNEL_ID = 'exit-alarm-rug-alerts'

setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

export async function ensureNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'android') {
    await setNotificationChannelAsync(RUG_CHANNEL_ID, {
      name: 'Rug Pull Alarms',
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 300, 150, 300],
      lightColor: '#EF4444',
      enableVibrate: true,
    })
  }

  const existing = await getPermissionsAsync()
  if (existing.status === 'granted') return true

  const requested = await requestPermissionsAsync()
  return requested.status === 'granted'
}

export async function triggerSimulatedRugAlert(params: {
  owner: string
  token?: TokenHolding | null
}): Promise<AlertEvent> {
  const targetMint = params.token?.mint ?? 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
  const targetSymbol = params.token?.symbol ?? 'BONK'
  const simulatedScore = Math.max(82, params.token?.risk.score ?? 86)
  const priceUsd = params.token?.priceUsd ?? 0
  const liquidityUsd = params.token?.liquidityUsd ?? 4200

  const event: AlertEvent = {
    id: `sim-${Date.now()}`,
    owner: params.owner || 'demo-watchlist',
    mint: targetMint,
    symbol: targetSymbol,
    severity: 'critical',
    title: `RUG ALARM: ${targetSymbol} (${simulatedScore}/100)`,
    body: `Liquidity dropped 48% & heavy sell pressure detected. Tap to Exit to USDC. (${ATTRIBUTION_TEXT})`,
    reason: 'Simulated rug trigger: -48% liquidity pull • 3.8x sell pressure',
    riskScore: simulatedScore,
    priceUsd,
    liquidityUsd,
    triggeredAt: new Date().toISOString(),
    attribution: ATTRIBUTION_TEXT,
  }

  prependLocalAlert(event)

  const granted = await ensureNotificationPermissions()
  if (granted) {
    await scheduleNotificationAsync({
      content: {
        title: event.title,
        body: event.body,
        sound: true,
        priority: AndroidNotificationPriority.MAX,
        data: {
          mint: targetMint,
          symbol: targetSymbol,
          action: 'open-exit',
        },
      },
      trigger: null,
    })
  }

  return event
}
