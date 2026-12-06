import Ionicons from '@expo/vector-icons/Ionicons'
import { Link } from 'expo-router'
import { Card } from 'heroui-native/card'
import { Pressable, View } from 'react-native'

import { SeekerVerifyCard } from '@/features/alarm/seeker-verify-card'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'

export function ToolsFeatureEntry() {
  const { tintColor } = useTheme()

  return (
    <ShellUiPage>
      <SeekerVerifyCard />
      <Link asChild href="/tools/wallet-actions">
        <Pressable accessibilityRole="button">
          <Card className="gap-2 p-5">
            <View className="flex-row items-center gap-2">
              <Ionicons color={tintColor} name="pulse-outline" size={22} />
              <Card.Title className="flex-1 text-xl font-bold">MWA Diagnostics</Card.Title>
              <Ionicons color={tintColor} name="chevron-forward" size={18} />
            </View>
            <Card.Description className="leading-relaxed">
              Verify Mobile Wallet Adapter readiness for SIWS authentication, dry-run exit intent signing, and emergency memo broadcast on your device.
            </Card.Description>
          </Card>
        </Pressable>
      </Link>
    </ShellUiPage>
  )
}
