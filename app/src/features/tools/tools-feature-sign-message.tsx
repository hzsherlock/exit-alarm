import { useMutation } from '@tanstack/react-query'
import type { useMobileWallet } from '@wallet-ui/react-native-kit'

import { ToolsUiActionCard } from '@/features/tools/ui/tools-ui-action-card'
import { executeWalletSignMessage } from '@/features/wallet/util/execute-wallet-sign-message'

export function ToolsFeatureSignMessage({
  signMessages,
}: {
  signMessages: ReturnType<typeof useMobileWallet>['signMessages']
}) {
  const { isPending, mutateAsync } = useMutation({
    mutationFn: (text: string) => executeWalletSignMessage({ text, signMessages }),
  })

  return (
    <ToolsUiActionCard
      actionLabel="Test Exit Intent Signature"
      defaultText="EXIT_ALARM_READINESS_PING_V1"
      description="Test MWA off-chain message signing used by Dry-Run Exit mode."
      isLoading={isPending}
      onSubmit={async (text) => {
        const signedPayload = await mutateAsync(text)

        return {
          description: `Signed payload: ${signedPayload}`,
          status: 'success',
          title: 'MWA Message Signature OK',
        }
      }}
      title="Dry-Run Intent Signer Check"
    />
  )
}
