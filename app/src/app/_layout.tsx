import '../global.css'

import Ionicons from '@expo/vector-icons/Ionicons'
import * as Notifications from 'expo-notifications'
import { useRouter } from 'expo-router'
import { Tabs } from 'expo-router/js-tabs'
import { useEffect, useRef } from 'react'
import { AppState, DeviceEventEmitter } from 'react-native'

import { extractSolanaMintFromText } from '@/features/alarm/api-client'
import { $demoMode } from '@/features/alarm/store'
import {
  clearAndroidSharedIntentText,
  getAndroidSharedIntentText,
} from '@/features/alarm/widget-bridge'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { useTheme } from '@/features/shell/data-access/use-theme'

export default function Layout() {
  return (
    <AppProviders>
      <AppTabs />
    </AppProviders>
  )
}

function AppTabs() {
  const { backgroundColor, isDark, mutedColor, tintColor } = useTheme()
  const router = useRouter()
  const lastSharedRef = useRef<{ mint: string; at: number } | null>(null)

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as
        | { mint?: string; symbol?: string; action?: string }
        | undefined
      if (data?.mint) {
        const mint = String(data.mint)
        const symbol = data.symbol ? String(data.symbol) : undefined
        if (data.action === 'open-risk') {
          router.push({
            pathname: '/token/[mint]',
            params: {
              mint,
              symbol,
            },
          })
          return
        }
        router.push({
          pathname: '/exit/[mint]',
          params: {
            mint,
            symbol,
            pct: '100',
            ...($demoMode.get() ? { programType: 'demo-watchlist' } : {}),
          },
        })
      }
    })
    return () => sub.remove()
  }, [router])

  useEffect(() => {
    const handleSharedText = (rawText: string) => {
      const mint = extractSolanaMintFromText(rawText)
      if (!mint) return
      const now = Date.now()
      if (lastSharedRef.current && lastSharedRef.current.mint === mint && now - lastSharedRef.current.at < 2000) {
        clearAndroidSharedIntentText()
        return
      }
      lastSharedRef.current = { mint, at: now }
      clearAndroidSharedIntentText()
      router.push({
        pathname: '/token/[mint]',
        params: { mint },
      })
    }

    const checkPendingShare = () => {
      void getAndroidSharedIntentText().then((text) => {
        if (text) {
          handleSharedText(text)
        }
      })
    }

    checkPendingShare()

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        checkPendingShare()
      }
    })

    const shareEventSub = DeviceEventEmitter.addListener('ExitAlarmSharedText', (text: unknown) => {
      if (typeof text === 'string' && text.length > 0) {
        handleSharedText(text)
      }
    })

    return () => {
      appStateSub.remove()
      shareEventSub.remove()
    }
  }, [router])

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor },
        tabBarActiveTintColor: tintColor,
        tabBarHideOnKeyboard: true,
        tabBarInactiveTintColor: mutedColor,
        tabBarStyle: {
          backgroundColor,
          borderTopColor: isDark ? '#1F2937' : '#E5E7EB',
        },
      }}
    >
      <Tabs.Screen
        name="(wallet)"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'shield-checkmark' : 'shield-checkmark-outline'} size={size} />
          ),
          title: 'Watchlist',
        }}
      />
      <Tabs.Screen
        name="alerts"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'notifications' : 'notifications-outline'} size={size} />
          ),
          title: 'Alerts',
        }}
      />
      <Tabs.Screen
        name="tools"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'construct' : 'construct-outline'} size={size} />
          ),
          title: 'Tools',
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons color={color as string} name={focused ? 'settings' : 'settings-outline'} size={size} />
          ),
          title: 'Settings',
        }}
      />
    </Tabs>
  )
}
