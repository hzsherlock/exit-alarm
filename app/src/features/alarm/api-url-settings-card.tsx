import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useState } from 'react'
import { Text, TextInput, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { formatError } from '@/features/wallet/util/format-error'
import { checkWorkerHealth } from './api-client'
import { $apiBaseUrl, setApiBaseUrl } from './store'

export function ApiUrlSettingsCard() {
  const { tintColor } = useTheme()
  const savedUrl = useStore($apiBaseUrl)
  const [draftUrl, setDraftUrl] = useState(savedUrl)
  const [checking, setChecking] = useState(false)
  const [healthStatus, setHealthStatus] = useState<string | null>(null)

  async function handleSaveAndTest() {
    setApiBaseUrl(draftUrl)
    setChecking(true)
    setHealthStatus(null)
    try {
      const health = await checkWorkerHealth()
      setHealthStatus(`Connected (${health.dataSource}) · ${health.attribution}`)
    } catch (error) {
      setHealthStatus(`Connection failed: ${formatError(error)}`)
    } finally {
      setChecking(false)
    }
  }

  return (
    <Card className="gap-3 p-5">
      <View className="flex-row items-center gap-2">
        <Ionicons color={tintColor} name="cloud-outline" size={22} />
        <Card.Title className="flex-1 text-xl font-bold">Exit Alarm API</Card.Title>
      </View>
      <Card.Description className="leading-relaxed">
        Cloudflare Worker endpoint (proxies CoinGecko API securely — zero API keys in the app).
      </Card.Description>
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        className="rounded-xl border border-neutral-300 bg-neutral-50 px-3 py-2.5 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
        onChangeText={setDraftUrl}
        placeholder="https://exit-alarm-api.your-subdomain.workers.dev"
        placeholderTextColor="#6B7280"
        value={draftUrl}
      />
      <Button isDisabled={checking} onPress={() => void handleSaveAndTest()} size="sm" variant="primary">
        <Button.Label>{checking ? 'Testing Worker...' : 'Save & Test Connection'}</Button.Label>
      </Button>
      {healthStatus ? (
        <Text className="text-xs text-neutral-600 dark:text-neutral-300">{healthStatus}</Text>
      ) : null}
    </Card>
  )
}
