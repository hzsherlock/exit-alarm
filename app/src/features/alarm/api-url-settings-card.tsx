import Ionicons from '@expo/vector-icons/Ionicons'
import { useStore } from '@nanostores/react'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { useState } from 'react'
import { Text, TextInput, View } from 'react-native'

import { useTheme } from '@/features/shell/data-access/use-theme'
import { formatError } from '@/features/wallet/util/format-error'
import { checkWorkerHealth } from './api-client'
import {
  $apiBaseUrl,
  DEFAULT_PROD_API_URL,
  setApiBaseUrl,
  validateApiBaseUrl,
} from './store'

export function ApiUrlSettingsCard() {
  const { tintColor } = useTheme()
  const savedUrl = useStore($apiBaseUrl)
  const [draftUrl, setDraftUrl] = useState(savedUrl)
  const [checking, setChecking] = useState(false)
  const [healthStatus, setHealthStatus] = useState<string | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)

  const trimmedDraft = draftUrl.trim().replace(/\/+$/, '')
  const isCustomActive =
    savedUrl !== DEFAULT_PROD_API_URL || (trimmedDraft.length > 0 && trimmedDraft !== DEFAULT_PROD_API_URL)

  async function handleSaveAndTest(overrideUrl?: string) {
    const target = overrideUrl ?? draftUrl
    const check = validateApiBaseUrl(target)
    if (!check.ok) {
      setValidationError(check.error ?? 'Invalid HTTPS API URL.')
      setHealthStatus(null)
      return
    }
    setValidationError(null)
    setApiBaseUrl(check.normalized)
    setDraftUrl(check.normalized)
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
        HTTPS Cloudflare Worker endpoint (proxies CoinGecko API and Jupiter swap assembly — zero API keys in the app).
      </Card.Description>

      {isCustomActive ? (
        <View className="gap-1 rounded-xl border border-red-500/50 bg-red-500/10 p-3">
          <Text className="text-xs font-bold text-red-600 dark:text-red-400">
            Security Warning: Custom API Endpoint
          </Text>
          <Text className="text-xs leading-relaxed text-red-700 dark:text-red-300">
            Risk reports and unsigned swap transactions will be fetched from this server. Only use an HTTPS server you trust.
          </Text>
        </View>
      ) : null}

      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        className="rounded-xl border border-neutral-300 bg-neutral-50 px-3 py-2.5 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-white"
        onChangeText={(text) => {
          setDraftUrl(text)
          if (validationError) setValidationError(null)
        }}
        placeholder={DEFAULT_PROD_API_URL}
        placeholderTextColor="#6B7280"
        value={draftUrl}
      />

      {validationError ? (
        <Text className="text-xs font-semibold text-red-600 dark:text-red-400">
          {validationError}
        </Text>
      ) : null}

      <View className="flex-row gap-2">
        <View className="flex-1">
          <Button isDisabled={checking} onPress={() => void handleSaveAndTest()} size="sm" variant="primary">
            <Button.Label>{checking ? 'Testing Worker...' : 'Save & Test Connection'}</Button.Label>
          </Button>
        </View>
        {isCustomActive ? (
          <Button
            isDisabled={checking}
            onPress={() => void handleSaveAndTest(DEFAULT_PROD_API_URL)}
            size="sm"
            variant="secondary"
          >
            <Button.Label>Reset Official</Button.Label>
          </Button>
        ) : null}
      </View>

      {healthStatus ? (
        <Text className="text-xs text-neutral-600 dark:text-neutral-300">{healthStatus}</Text>
      ) : null}
    </Card>
  )
}
