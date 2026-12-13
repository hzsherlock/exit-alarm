import { Stack } from 'expo-router/stack'

import { ClusterUiSelect } from '@/features/cluster/ui/cluster-ui-select'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiHeaderTitle } from '@/features/shell/ui/shell-ui-page-header'

export default function WalletLayout() {
  const { foregroundColor, navigationHeaderOptions, tintColor } = useTheme()

  return (
    <Stack
      screenOptions={{
        gestureEnabled: true,
        ...navigationHeaderOptions,
      }}
    >
      <Stack.Screen
        name="index"
        options={{
          headerRight: () => <ClusterUiSelect contentWidth={280} triggerClassName="min-w-36 rounded-xl px-3 py-2" />,
          headerTitle: () => (
            <ShellUiHeaderTitle
              foregroundColor={foregroundColor}
              icon="shield-checkmark-outline"
              tintColor={tintColor}
              title="Exit Alarm"
            />
          ),
          title: 'Exit Alarm',
        }}
      />
      <Stack.Screen
        name="radar"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle
              foregroundColor={foregroundColor}
              icon="radio-outline"
              tintColor="#EF4444"
              title="Threat Radar"
            />
          ),
          title: 'Threat Radar',
        }}
      />
      <Stack.Screen
        name="token/[mint]"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle
              foregroundColor={foregroundColor}
              icon="analytics-outline"
              tintColor={tintColor}
              title="Risk Report"
            />
          ),
          title: 'Risk Report',
        }}
      />
      <Stack.Screen
        name="exit/[mint]"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle
              foregroundColor={foregroundColor}
              icon="flash-outline"
              tintColor="#EF4444"
              title="Exit to USDC"
            />
          ),
          title: 'Exit to USDC',
        }}
      />
      <Stack.Screen
        name="panic-exit"
        options={{
          headerTitle: () => (
            <ShellUiHeaderTitle
              foregroundColor={foregroundColor}
              icon="flash-outline"
              tintColor="#EF4444"
              title="Panic Exit All"
            />
          ),
          title: 'Panic Exit All',
        }}
      />
      <Stack.Screen
        name="activity"
        options={{
          headerRight: () => <ClusterUiSelect contentWidth={280} triggerClassName="min-w-36 rounded-xl px-3 py-2" />,
          headerTitle: () => (
            <ShellUiHeaderTitle
              foregroundColor={foregroundColor}
              icon="time-outline"
              tintColor={tintColor}
              title="Activity"
            />
          ),
          title: 'Activity',
        }}
      />
    </Stack>
  )
}
